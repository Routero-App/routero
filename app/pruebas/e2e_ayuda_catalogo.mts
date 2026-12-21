/*
  pruebas/e2e_ayuda_catalogo.mts — "?" help buttons in the product editor and in Settings → Price and minimum (Playwright + Chrome).
  Usage: node pruebas/e2e_ayuda_catalogo.mts
  Covers:
   - the new-product editor has a "?" button next to Category, Applies Soda Tax and, on each pack, Units/case, Ounces, SKU, Price per case,
     Cost per case, Use suggested price, Initial stock and Minimum; an existing pack also has them on Stock and Active
   - every button is a type=button with the aria-label "Help: <field>", and is at least 24px wide
   - a click opens a dialog titled with the field, with "what it is" and "Connected to", and "Got it" closes it
   - the cost help names the suggested price; the suggested-price help names Settings → Price and minimum
   - Settings → Price and minimum has the same "?" next to the margin field
   - the "?" does not change the data (no save, the click does not submit)
*/
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { rutaIndex } from "./ayuda_pagina.mts";

declare const LP: any; // page global of the app

const INIT =
  "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;";
const errors: string[] = [];
let steps = 0;
function step(t: string): void {
  steps += 1;
  console.log(`  ${String(steps).padStart(2)}. ${t}`);
}

async function open(nav: Browser): Promise<Page> {
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(INIT);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`console ${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errors.push(`page error: ${e}`));
  await pg.goto("file://" + rutaIndex());
  await pg.waitForSelector("body.listo");
  await pg.evaluate(() => LP.datos.cargarDemo());
  return pg;
}

async function go(pg: Page, route: string, wait: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, route);
  await pg.waitForSelector(wait);
  await pg.waitForTimeout(150);
}

/** Opens the help of the button with this aria-label inside `dentro`; returns the dialog text and closes it with "Got it". */
async function openHelp(pg: Page, inside: string, field: string): Promise<string> {
  const b = pg.locator(`${inside} button.btn-ayuda[aria-label="Help: ${field}"]`).first();
  assert.equal(await b.count(), 1, `no help button for ${field}`);
  assert.equal(await b.getAttribute("type"), "button");
  assert.ok(((await b.boundingBox())?.width ?? 0) >= 24, "tap size");
  await b.click();
  const m = pg.locator(".modal[role=dialog]");
  await m.waitFor();
  assert.equal((await m.locator("h2").innerText()).trim(), field);
  const text = await m.locator(".modal-cuerpo").innerText();
  assert.ok(text.includes("Connected to:"), text);
  await m.locator(".modal-pie button", { hasText: "Got it" }).click();
  await pg.waitForSelector(".modal[role=dialog]", { state: "detached" });
  return text;
}

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const pg = await open(nav);

  await go(pg, "catalogo/nuevo", "[data-a=guardar]");
  const outside = pg.evaluate(() => location.hash);
  const before = await pg.evaluate(() => LP.datos.productos().length);
  await pg.click("[data-a=agregar-una]");
  await pg.waitForSelector(".var-tarjeta");
  for (const field of [
    "Category",
    "Applies Soda Tax (sugary drinks)",
    "Units/case",
    "Ounces",
    "SKU",
    "Price per case",
    "Cost per case",
    "Use suggested price",
    "Initial stock",
    "Minimum",
  ]) {
    await openHelp(pg, "body", field);
  }
  step("New product: every hard-to-read field has a '?' with a titled dialog, 'Connected to', and 'Got it' closes it");

  const cost = await openHelp(pg, "#pf-var", "Cost per case");
  assert.ok(cost.includes("Use suggested price"), cost);
  const sug = await openHelp(pg, "#pf-var", "Use suggested price");
  assert.ok(sug.includes("Settings → Price and minimum"), sug);
  step("The cost help names the suggested price and the suggested-price help says where the margin is set");

  assert.equal(await pg.evaluate(() => location.hash), await outside, "the help does not navigate");
  assert.equal(await pg.evaluate(() => LP.datos.productos().length), before, "the help does not save");
  step("Clicking '?' neither navigates nor saves");

  const pid = await pg.evaluate(() => LP.datos.productos()[0].id);
  await go(pg, "catalogo/" + pid, "#pf-nombre");
  await pg.waitForSelector(".var-tarjeta");
  await openHelp(pg, "#pf-var", "Stock");
  await openHelp(pg, "#pf-var", "Active");
  step("Existing product: Stock and Active have their help too");

  // Layout (tester, Dec 10): the inputs of a row line up whether or not their label has a "?", and Cost per case is not squeezed
  const box = async (sel: string) => (await pg.locator(`#pf-var .var-tarjeta >> nth=0 >> ${sel}`).boundingBox())!;
  const tops = await Promise.all(
    ["tamano", "sabor", "unidades", "oz", "sku"].map(async (k) => (await box(`input[data-k="${k}"]`)).y)
  );
  assert.ok(Math.max(...tops) - Math.min(...tops) <= 1, "first row inputs line up: " + JSON.stringify(tops));
  const price = await box('input[data-k="precio"]');
  const boxCost = await box('input[data-k="costo"]');
  assert.ok(Math.abs(price.y - boxCost.y) <= 1, "price and cost line up");
  assert.ok(boxCost.width >= price.width * 0.9, `cost (${boxCost.width}px) as wide as price (${price.width}px)`);
  assert.ok((await box('input[data-k="activo"]')).width < 40, "Active stays a check box");
  step("Pack card: inputs line up with or without '?', and Cost per case is as wide as Price per case");

  await go(pg, "config/precio", "#cp-margen");
  const m = await openHelp(pg, "body", (await pg.locator("label[for=cp-margen]").innerText()).trim());
  assert.ok(m.includes("Use suggested price"), m);
  step("Settings → Price and minimum: the margin field has the same '?' and names what it feeds");

  await nav.close();
  assert.ok(!errors.length, `Console errors: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 console errors");
  console.log(`\nOK e2e_ayuda_catalogo: ${steps} steps`);
}

if (import.meta.main) {
  await main();
}
