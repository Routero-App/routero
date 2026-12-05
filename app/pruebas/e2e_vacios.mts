/*
  pruebas/e2e_vacios.mts — friendly empty states, "?" help in more places and field-level validation (Playwright + Chrome).
  Usage: node pruebas/e2e_vacios.mts [index]
  Covers:
   - an empty Catalog shows the "nothing yet" card: an illustration (svg) and a primary button that goes to #/catalogo/nuevo
   - with a search that matches nothing it shows the "no results" card, and "Clear filters" resets the search and brings the rows back
   - the Point of Sale shows the empty-ticket card
   - the "?" next to the payment method in the Point of Sale opens a dialog with the "Connected to" line
   - saving a new customer without a name shows the error under the field (.campo-error, aria-invalid), focuses the input, shows no toast
   - at 390px wide the help rows never overflow the page horizontally
*/
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { rutaIndex } from "./ayuda_pagina.mts";

declare const LP: any; // page global of the app

const INIT =
  "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;";
const errores: string[] = [];
let pasos = 0;
function paso(t: string): void {
  pasos += 1;
  console.log(`  ${String(pasos).padStart(2)}. ${t}`);
}

async function abrir(nav: Browser, ancho: number, demo: boolean): Promise<Page> {
  const toque = ancho < 700;
  const ctx = await nav.newContext({
    viewport: { width: ancho, height: toque ? 844 : 768 },
    hasTouch: toque,
    isMobile: toque,
  });
  await ctx.addInitScript(INIT);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(`console ${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errores.push(`page error: ${e}`));
  await pg.goto("file://" + rutaIndex());
  await pg.waitForSelector("body.listo");
  if (demo) await pg.evaluate(() => LP.datos.cargarDemo());
  return pg;
}

async function ir(pg: Page, ruta: string, esperar: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, ruta);
  await pg.waitForSelector(esperar);
  await pg.waitForTimeout(150);
}

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });

  // 1) Catalog, first use
  let pg = await abrir(nav, 1024, false);
  await ir(pg, "catalogo", "#li-res .vacio-amable");
  const tarjeta = pg.locator("#li-res .vacio-amable");
  assert.equal((await tarjeta.locator("h3").innerText()).trim(), "Your catalog is empty");
  assert.equal(await tarjeta.locator("svg").count(), 1, "illustration");
  const primario = tarjeta.locator(".btn-primario");
  assert.equal(await primario.count(), 1, "one primary button");
  await primario.click();
  await pg.waitForFunction(() => location.hash === "#/catalogo/nuevo");
  paso("Catalog with no products: 'nothing yet' card with an illustration and a primary button to #/catalogo/nuevo");

  // 2) Catalog, no results
  pg = await abrir(nav, 1024, true);
  await ir(pg, "catalogo", "#li-res .renglon-var, #li-res .fila-lista");
  const q = pg.locator("#k-q");
  await q.fill("zzqqxx");
  await pg.waitForSelector("#li-res .vacio-amable");
  const sin = pg.locator("#li-res .vacio-amable");
  assert.equal((await sin.locator("h3").innerText()).trim(), "Nothing matches");
  assert.equal(await sin.locator("svg").count(), 1);
  await sin.getByRole("button", { name: "Clear filters" }).click();
  await pg.waitForSelector("#li-res .renglon-var, #li-res .fila-lista");
  assert.equal(await q.inputValue(), "", "the search is cleared");
  assert.equal(await pg.locator("#li-res .vacio-amable").count(), 0);
  paso(
    "Catalog with a search that matches nothing: 'no results' card; 'Clear filters' resets the search and the rows return"
  );

  // 3) POS empty ticket
  await ir(pg, "pos/nueva", "#pos-lineas");
  const ticket = pg.locator("#pos-lineas .vacio-amable");
  assert.equal((await ticket.locator("h3").innerText()).trim(), "The ticket is empty");
  paso("Point of Sale: the empty ticket shows the friendly card");

  // 4) POS payment help
  await pg.click("#pos-pago-toggle");
  const ayuda = pg
    .locator("#pos-metodos ~ *, .pos-pago-detalle")
    .locator('button.btn-ayuda[aria-label="Help: Payment method"]');
  assert.equal(await ayuda.count(), 1, "help on the payment method");
  await ayuda.click();
  const m = pg.locator(".modal[role=dialog]");
  await m.waitFor();
  const texto = await m.locator(".modal-cuerpo").innerText();
  assert.ok(texto.includes("Connected to"), texto);
  assert.ok(/credit/i.test(texto), texto);
  await m.getByRole("button", { name: "Got it" }).click();
  paso("POS payment method '?' opens a dialog that explains credit and has the 'Connected to' line");

  // 5) Customer form: inline error, focus, no toast
  await ir(pg, "clientes/nuevo", "#cf-guardar");
  await pg.click("#cf-guardar");
  await pg.waitForSelector(".campo-error");
  assert.equal(await pg.locator("#cf-nombre").getAttribute("aria-invalid"), "true");
  const desc = await pg.locator("#cf-nombre").getAttribute("aria-describedby");
  assert.ok(desc && (await pg.locator("#" + desc).innerText()).length > 0, "described by the error line");
  assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "cf-nombre");
  assert.equal(await pg.locator("#toasts .toast").count(), 0, "no toast");
  await pg.fill("#cf-nombre", "A");
  await pg.fill("#cf-nombre", "Ana");
  paso("New customer: saving without a name shows .campo-error under the field, focuses it and shows no toast");

  // 6) narrow screens: help rows do not widen the page
  pg = await abrir(nav, 390, true);
  for (const r of ["inventario", "entregas", "clientes/nuevo", "config/numeracion"]) {
    await ir(pg, r, "#contenido *");
    const ancho = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(ancho <= 0, `${r}: horizontal overflow of ${ancho}px`);
  }
  paso("390px: Inventory, Deliveries, the customer form and Settings → Numbering do not overflow horizontally");

  await nav.close();
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 console errors");
  console.log(`\nOK e2e_vacios: ${pasos} steps`);
}

if (import.meta.main) {
  await main();
}
