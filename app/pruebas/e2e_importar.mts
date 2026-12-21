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

const { RAIZ: ROOT, CAP } = L;
const ENGLISH = 'window.LP_IDIOMA_INICIAL = "en";';
const BIG = parseInt(process.env.IMP_N ?? "5000", 10);

async function go(pg: Page, route: string, selector: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = r;
  }, route);
  await pg.waitForSelector(selector);
}

async function upload(pg: Page, name: string, text: string | Buffer): Promise<void> {
  await pg.setInputFiles("#im-archivo", [
    { name: name, mimeType: "text/csv", buffer: Buffer.isBuffer(text) ? text : Buffer.from(text, "utf-8") },
  ]);
}

async function confirm(pg: Page): Promise<void> {
  await pg.click("#capa-modales .btn-primario, #capa-modales .btn-peligro");
}

async function wait_toast(pg: Page, text: string, t = 15000): Promise<void> {
  await pg.waitForFunction((x) => document.getElementById("toasts")!.innerText.includes(x), text, { timeout: t });
}

async function customers_by(pg: Page, pattern: string): Promise<any[]> {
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
    pattern
  );
}

async function readDownload(d: import("playwright").Download): Promise<string> {
  return fs.readFileSync((await d.path()) as string, "utf-8");
}

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const fake = new L.Falso(
    { "dueno@x.com": { clave: "clave1234", nombre: "Dora Owner" } },
    { "dueno@x.com": [{ ...M1, rol: "dueno" }] }
  );
  const errors: string[] = [];

  const { ctx, pg, errores: errs } = await L.nuevo(nav, fake, ENGLISH);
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
  await go(pg, "#/config/importar-clientes", "#im-archivo");
  let [d] = await Promise.all([pg.waitForEvent("download"), pg.click("#im-plantilla")]);
  const header = (await readDownload(d)).replace(/^﻿+/, "").split("\r\n")[0].split(",");
  assert.ok(
    header[0] === "Name" && header.includes("Address") && header.at(-1) === "Credit limit",
    JSON.stringify(header)
  );
  await go(pg, "#/config/importar-productos", "#im-archivo");
  [d] = await Promise.all([pg.waitForEvent("download"), pg.click("#im-plantilla")]);
  const headerP2 = (await readDownload(d)).replace(/^﻿+/, "").split("\r\n")[0].split(",");
  assert.ok(headerP2.includes("Category") && headerP2.includes("SKU"), JSON.stringify(headerP2));
  step("Plantilla de clientes (con el campo personalizado «Credit limit») y de productos (con SKU)");

  // ---- 2) unclosed quote ----
  await go(pg, "#/config/importar-clientes", "#im-archivo");
  await upload(pg, "mala.csv", 'Name,Address\nUno,Calle 1\nDos,"Calle sin cerrar\nTres,Calle 3\n');
  await pg.waitForSelector("#im-aviso .aviso-caja");
  await expect(pg.locator("#im-aviso")).toContainText("Line 3: a quotation mark is opened and never closed");
  assert.ok(
    (await pg.locator("#im-importar").count()) === 0 && (await pg.locator("#im-paso2 select").count()) === 0,
    "no se ofrece importar un archivo roto"
  );
  step("Una comilla sin cerrar se avisa con su línea y no importa nada (no se traga el resto en silencio)");

  // ---- 3) BOM + CRLF + ';' + line break between quotes + blank line + errors ----
  const txt =
    "﻿Name;Address;Phone;Credit limit\r\n" +
    'Alfa;"1 Main St\nApt 2";215-555-0001;100\r\n' + // lines 2-3
    "\r\n" + // 4 blank
    "Beta;2 Main St;215-555-0002;mucho\r\n" + // 5: invalid number
    'Gamma;3 Main St;215-555-0003;"1,500"\r\n' + // 6
    ";4 Main St;;\r\n"; // 7: no name
  await upload(pg, "clientes.csv", txt);
  await pg.waitForSelector("#im-importar");
  assert.equal(
    await pg
      .locator('select[data-k="cp:fabcd1"]')
      .evaluate((s: HTMLSelectElement) => s.options[s.selectedIndex].textContent),
    "Credit limit"
  );
  let prev = await pg.innerText("#im-paso3");
  assert.ok(prev.includes("2 new") && prev.includes("2 with errors (skipped)"), prev.slice(0, 300));
  const rows: string[][] = await pg.evaluate(() =>
    [...document.querySelectorAll("#im-paso3 tbody tr")].map((tr) => [
      (tr as HTMLTableRowElement).cells[0].textContent!,
      (tr as HTMLTableRowElement).cells[2].textContent!,
    ])
  );
  assert.deepEqual(
    rows.map((f) => f[0]),
    ["2", "5", "6", "7"],
    JSON.stringify(rows)
  );
  assert.ok(
    rows[1][1].includes("Invalid value in column Credit limit.") && rows[3][1].includes("No name"),
    JSON.stringify(rows)
  );
  await pg.screenshot({ path: path.join(CAP, `${name}-importar-vista.png`) });
  step(
    "BOM, CRLF, separador ;, comillas con salto de línea y línea en blanco: filas 2, 5, 6, 7 (números físicos del archivo) con su motivo"
  );

  // ---- 4) errors file ----
  [d] = await Promise.all([pg.waitForEvent("download"), pg.click("#im-errores")]);
  const err = (await readDownload(d)).replace(/^﻿+/, "").split("\r\n");
  assert.equal(err[0], "Name,Address,Phone,Credit limit,Row,Reason", err[0]);
  assert.ok(err[1].startsWith("Beta,2 Main St,215-555-0002,mucho,5,") && err[1].includes("Credit limit"), err[1]);
  assert.ok(err[2].startsWith(",4 Main St,,,7,") && err[2].includes("No name"), err[2]);
  step("«Download errors»: CSV con las filas malas tal como venían + Row + Reason");

  // ---- 5) import: with errors the screen keeps the result ----
  await pg.click("#im-importar");
  await confirm(pg);
  await pg.waitForSelector("#im-resultado");
  await expect(pg.locator("#im-resultado")).toContainText(
    "2 added, 0 updated, 0 skipped as duplicates, 2 with errors."
  );
  assert.equal(await pg.locator("#im-resultado #im-errores").count(), 1);
  const cs = await customers_by(pg, "^(Alfa|Gamma|Beta)$");
  assert.deepEqual(cs.map((c) => c.nombre).sort(), ["Alfa", "Gamma"], JSON.stringify(cs));
  assert.ok(
    cs.filter((c) => c.nombre === "Alfa")[0].direccion === "1 Main St\nApt 2" &&
      JSON.stringify(cs.filter((c) => c.nombre === "Gamma")[0].campos) === JSON.stringify({ fabcd1: 1500 }),
    JSON.stringify(cs)
  );
  await expect(pg.locator("#im-ultima")).toContainText("Last import");
  step(
    "Importar: 2 nuevos, 2 con error; el resultado queda en pantalla con «Download errors» y la tarjeta «Last import»"
  );

  // ---- 6) update mode + undo from the notice ----
  await go(pg, "#/config/importar-clientes", "#im-archivo");
  await upload(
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
  await confirm(pg);
  await pg.waitForSelector("#c-tabla"); // no errors: back to the list with the notice
  await wait_toast(pg, "1 added, 2 updated");
  let alfa = (await customers_by(pg, "^Alfa$"))[0];
  assert.ok(
    alfa.telefono === "215-555-9999" && JSON.stringify(alfa.campos) === JSON.stringify({ fabcd1: 100 }),
    JSON.stringify(alfa)
  );
  assert.equal((await customers_by(pg, "^Delta$")).length, 1);
  await pg.click("#toasts .toast-deshacer");
  await wait_toast(pg, "Import undone");
  alfa = (await customers_by(pg, "^Alfa$"))[0];
  assert.equal(alfa.telefono, "215-555-0001", JSON.stringify(alfa));
  assert.ok(
    (await customers_by(pg, "^Delta$")).length === 0 && (await customers_by(pg, "^Gamma$")).length === 1,
    "solo se deshace la última importación"
  );
  step(
    "Modo «Update»: 1 nuevo + 2 actualizados; «Undo» del aviso restaura el teléfono y quita lo creado, sin tocar la importación anterior"
  );

  // ---- 7) undo from the screen + permissions ----
  await go(pg, "#/config/importar-clientes", "#im-archivo");
  assert.equal(await pg.locator("#im-deshacer").count(), 0, "ya no hay nada que deshacer");
  await upload(pg, "tres.csv", "Name,Address,Phone\nEpsilon,6 Main St,215-555-0006\n");
  await pg.waitForSelector("#im-importar");
  await pg.click("#im-importar");
  await confirm(pg);
  await pg.waitForSelector("#c-tabla");
  await go(pg, "#/config/importar-clientes", "#im-deshacer");
  await pg.evaluate(() => LP.permisos.poner({ rol: "vendedor", empresaId: "e-1", usuarioId: "u", nombre: "V" }));
  await go(pg, "#/clientes", "#c-tabla");
  await pg.evaluate(() => {
    location.hash = "#/config/importar-clientes";
  });
  await pg.waitForTimeout(400);
  assert.equal(await pg.locator("#im-archivo").count(), 0, "el vendedor no llega a la pantalla de importar");
  const rejected: string = await pg.evaluate(() =>
    LP.importar.deshacer().then(
      () => "ok",
      (e: any) => e.message
    )
  );
  assert.ok(rejected.includes("permission"), rejected);
  assert.equal(await pg.evaluate(() => LP.importar.puedeDeshacer("clientes")), false);
  assert.equal((await customers_by(pg, "^Epsilon$")).length, 1);
  await pg.evaluate(() => LP.permisos.poner({ rol: "despacho", empresaId: "e-1", usuarioId: "u", nombre: "D" }));
  await go(pg, "#/config/importar-clientes", "#im-archivo");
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
  await go(pg, "#/config/importar-productos", "#im-archivo");
  await go(pg, "#/config/importar-clientes", "#im-deshacer");
  await pg.click("#im-deshacer");
  await confirm(pg);
  await wait_toast(pg, "Import undone");
  assert.deepEqual(await customers_by(pg, "^Epsilon$"), []);
  await pg.waitForTimeout(300);
  assert.equal(await pg.locator("#im-deshacer").count(), 0, await pg.innerText("#im-ultima"));
  step("Deshacer desde la pantalla: oculto y rechazado sin permiso; con permiso quita lo importado");

  // ---- 8) products: sku, update and undo ----
  await go(pg, "#/config/importar-productos", "#im-archivo");
  await upload(
    pg,
    "p.csv",
    "Category,Product,Size,Flavor,Units,Price,SKU\nSnacks,Chips CSV,2 oz,Queso,48,19.99,CHIP-Q\nSnacks,Chips CSV,2 oz,Picante,48,,CHIP-P\n"
  );
  await pg.waitForSelector("#im-importar");
  await pg.click("#im-importar");
  await confirm(pg);
  await wait_toast(pg, "2 added, 0 updated");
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
  await go(pg, "#/config/importar-productos", "#im-archivo");
  await upload(pg, "p2.csv", "Category,Product,Size,Flavor,Price,SKU\nSnacks,Nombre distinto,9 oz,Otro,25.00,chip-q\n");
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
  await confirm(pg);
  await wait_toast(pg, "0 added, 1 updated");
  let q = await pg.evaluate(() =>
    LP.datos
      .productos()
      .filter((p: any) => p.nombre === "Chips CSV")[0]
      .variantes.map((v: any) => [v.sku, v.precio, v.tamano])
  );
  assert.ok(q[0][1] === 2500 && q[0][2] === "9 oz" && q.length === 2, JSON.stringify(q));
  await pg.click("#toasts .toast-deshacer");
  await wait_toast(pg, "Import undone");
  q = await pg.evaluate(() =>
    LP.datos
      .productos()
      .filter((p: any) => p.nombre === "Chips CSV")[0]
      .variantes.map((v: any) => [v.precio, v.tamano])
  );
  assert.deepEqual(q[0], [1999, "2 oz"], JSON.stringify(q));
  await go(pg, "#/config/importar-productos", "#im-archivo"); // the previous one (Chips creation) can no longer be undone: only the last
  assert.equal(await pg.locator("#im-deshacer").count(), 0);
  step(
    "Productos: el sku encuentra la presentación aunque el nombre cambie; actualizar y Undo restauran precio y tamaño"
  );

  // ---- 9) many rows: progress, cancel, no freezing ----
  const bigRows = ["Name,Address,Phone"];
  for (let i = 0; i < BIG; i++) {
    bigRows.push(`Masivo ${i},${i} Big St,215-${String(i % 1000).padStart(3, "0")}-${String(i).padStart(4, "0")}`);
  }
  const csv_big = Buffer.from(bigRows.join("\n") + "\n");
  await go(pg, "#/config/importar-clientes", "#im-archivo");
  await upload(pg, "grande.csv", csv_big);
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
  await confirm(pg);
  await pg.waitForSelector("#im-prog", { timeout: 5000 });
  assert.equal(await pg.locator("#im-cancelar").count(), 1);
  await pg.evaluate(() => document.getElementById("im-cancelar")!.click());
  await pg.waitForSelector("#im-resultado", { timeout: 60000 });
  await expect(pg.locator("#im-resultado")).toContainText("Import cancelled.");
  const done: number = await pg.evaluate(
    () => LP.datos.clientes().filter((c: any) => /^Masivo \d+$/.test(c.nombre)).length
  );
  assert.ok(0 < done && done < BIG && done % 500 === 0, String(done));
  await expect(pg.locator("#im-ultima")).toContainText(`${done} added`);
  await pg.click("#im-deshacer");
  await confirm(pg);
  await wait_toast(pg, "Import undone");
  assert.equal(
    await pg.evaluate(() => LP.datos.clientes().filter((c: any) => /^Masivo \d+$/.test(c.nombre)).length),
    0
  );
  assert.equal(
    await pg.locator("#im-resultado").count(),
    0,
    "tras Undo, la tarjeta de resultado de la importación cancelada ya no se muestra"
  );
  step(`Cancelar a media importación: queda lo de los lotes ya guardados (${done} de ${BIG}) y se deshace completo`);
  await upload(pg, "grande.csv", csv_big);
  await pg.waitForSelector("#im-importar", { timeout: 60000 });
  await pg.click("#im-importar");
  await confirm(pg);
  await pg.waitForSelector("#c-tabla", { timeout: 120000 });
  await wait_toast(pg, `${BIG} added`);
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
  step(
    `${BIG} filas importadas por lotes con progreso; la pantalla nunca estuvo más de ${Math.trunc(gap)} ms sin responder`
  );

  errors.push(...errs);
  await ctx.close();
  assert.ok(!fake.externas.length, JSON.stringify(fake.externas.slice(0, 5)));
  assert.ok(!errors.length, `Errores de consola: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 peticiones a otros servidores y 0 errores de consola");
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: rutaIndex(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== importar: ${routes[c]} ==`);
      try {
        await run(c, "file://" + routes[c], nav);
        console.log("  OK");
      } catch (e) {
        failures++;
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!failures ? "TODO EN VERDE" : `${failures} con fallas`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
