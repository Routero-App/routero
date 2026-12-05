/*
  pruebas/e2e_avisos.mts — Actions that used to give no feedback now say why (Playwright + Google Chrome). Sample data only.
  Usage: node pruebas/e2e_avisos.mts
  Covers:
   - point of sale: a tap on the disabled save area, or on "View ticket", with an empty ticket shows "Add at least one product to the ticket."
     (toast aviso); with a product in the ticket the save button works and shows no such toast
   - new customer / new product: Save with required fields missing shows "Check the highlighted fields." and keeps the inline error
*/
import path from "node:path";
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

async function abrir(nav: Browser, vista: [number, number]): Promise<Page> {
  const toque = vista[0] < 700;
  const ctx = await nav.newContext({
    viewport: { width: vista[0], height: vista[1] },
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
  await pg.evaluate(() => LP.datos.cargarDemo());
  return pg;
}

async function ir(pg: Page, ruta: string, esperar: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, ruta);
  await pg.waitForSelector(esperar);
  await pg.waitForTimeout(150);
}

/** The text of every toast on screen of one kind. */
function toasts(pg: Page, tipo: string): Promise<string[]> {
  return pg.evaluate(
    (t) => Array.from(document.querySelectorAll(`#toasts .toast.${t} .toast-texto`)).map((e) => e.textContent || ""),
    tipo
  );
}

/** A real tap at the centre of an element (a disabled button never gets a click, so no locator.click here). */
async function tocar(pg: Page, selector: string): Promise<void> {
  const c = (await pg.locator(selector).boundingBox())!;
  await pg.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
  await pg.waitForTimeout(150);
}

const VACIO = "Add at least one product to the ticket.";
const REVISAR = "Check the highlighted fields.";

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });

  let pg = await abrir(nav, [1194, 834]);
  await ir(pg, "pos/nueva", "#pos-resultados");
  assert.ok(await pg.locator("#pos-cobrar").isDisabled(), "the save button stays disabled with an empty ticket");
  await tocar(pg, "#pos-cobrar");
  assert.deepEqual(await toasts(pg, "aviso"), [VACIO]);
  await tocar(pg, "#pos-cobrar");
  assert.deepEqual(await toasts(pg, "aviso"), [VACIO], "repeated taps show one toast");
  paso("POS: tapping the disabled save button with an empty ticket shows the 'Add at least one product' toast");

  await pg.evaluate(() => {
    const c = LP.datos.config();
    c.modoToquePos = "tradicional"; // a tap adds one unit
    LP.datos.guardarConfig(c);
  });
  await pg.locator("#pos-resultados .renglon-var").nth(1).click();
  await pg.waitForTimeout(300);
  if (await pg.locator("#pos-cobrar").isDisabled()) throw new Error("the save button should be enabled with a product");
  assert.equal(await pg.evaluate(() => document.getElementById("pos-cobrar")!.style.pointerEvents), "");
  await pg.evaluate(() => document.getElementById("toasts")!.replaceChildren());
  await pg.locator("#pos-cobrar").click({ trial: true });
  assert.deepEqual(await toasts(pg, "aviso"), []);
  paso("POS: with a product in the ticket the save button is enabled and shows no empty-ticket toast");

  pg = await abrir(nav, [375, 812]);
  await ir(pg, "pos/nueva", "#pos-resultados");
  await pg.click("[data-a=ver-carrito]");
  await pg.waitForTimeout(150);
  assert.deepEqual(await toasts(pg, "aviso"), [VACIO]);
  paso("POS (narrow): 'View ticket' with nothing in the ticket shows the same toast");

  pg = await abrir(nav, [1194, 834]);
  await ir(pg, "clientes/nuevo", "#cf-guardar");
  await pg.click("#cf-guardar");
  await pg.waitForTimeout(150);
  assert.deepEqual(await toasts(pg, "aviso"), [REVISAR]);
  assert.ok(await pg.locator(".con-error .error-campo").first().isVisible(), "the inline error stays");
  paso("New customer: Save with the name missing shows 'Check the highlighted fields.' and keeps the inline error");

  await ir(pg, "catalogo/nuevo", "[data-a=guardar]");
  await pg.evaluate(() => document.getElementById("toasts")!.replaceChildren());
  await pg.click("[data-a=guardar]");
  await pg.waitForTimeout(150);
  assert.deepEqual(await toasts(pg, "aviso"), [REVISAR]);
  assert.ok(await pg.locator(".con-error .error-campo").first().isVisible(), "the inline error stays");
  paso("New product: Save with the name missing shows the same toast and keeps the inline error");

  await nav.close();
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 console errors");
  console.log(`\nOK e2e_avisos: ${pasos} steps`);
}

if (import.meta.main) {
  await main();
}
