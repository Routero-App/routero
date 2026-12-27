/*
  tests/e2e_empty_states.mts — friendly empty states, "?" help in more places and field-level validation (Playwright + Chrome).
  Usage: node tests/e2e_empty_states.mts [index]
  Covers:
   - an empty Catalog shows the "nothing yet" card: an illustration (svg) and a primary button that goes to #/catalogo/nuevo
   - with a search that matches nothing it shows the "no results" card, and "Clear filters" resets the search and brings the rows back
   - the Point of Sale shows the empty-ticket card
   - the "?" next to the payment method in the Point of Sale opens a dialog with the "Connected to" line
   - saving a new customer without a name shows the error under the field (.campo-error, aria-invalid), focuses the input, shows no toast
   - Payments shows the customers who owe in pages of 40, apart from the pages of the payment history
   - "Record payment" for a customer who owes a sample ticket and a real one offers only the real one, and "Full balance" saves
   - at 390px wide the help rows never overflow the page horizontally
*/
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { indexPath } from "./helper_page.mts";
import { INIT as CATALOG, photoPaths } from "./seed_la_popular.mts"; // the invented catalog, with its own customers

declare const LP: any; // page global of the app

const INIT =
  "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;";
const errors: string[] = [];
let steps = 0;
function step(t: string): void {
  steps += 1;
  console.log(`  ${String(steps).padStart(2)}. ${t}`);
}

async function open(nav: Browser, width: number, demo: boolean, catalog = false): Promise<Page> {
  const tap = width < 700;
  const ctx = await nav.newContext({
    viewport: { width: width, height: tap ? 844 : 768 },
    hasTouch: tap,
    isMobile: tap,
  });
  await ctx.addInitScript((catalog ? CATALOG : "") + INIT);
  if (catalog) await photoPaths(ctx);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`console ${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errors.push(`page error: ${e}`));
  await pg.goto("file://" + indexPath());
  await pg.waitForSelector("body.listo");
  if (demo) await pg.evaluate(() => LP.datos.cargarDemo());
  return pg;
}

async function go(pg: Page, route: string, wait: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, route);
  await pg.waitForSelector(wait);
  await pg.waitForTimeout(150);
}

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });

  // 1) Catalog, first use
  let pg = await open(nav, 1024, false);
  await go(pg, "catalogo", "#li-res .vacio-amable");
  const card = pg.locator("#li-res .vacio-amable");
  assert.equal((await card.locator("h3").innerText()).trim(), "Your catalog is empty");
  assert.equal(await card.locator("svg").count(), 1, "illustration");
  const primary = card.locator(".btn-primario");
  assert.equal(await primary.count(), 1, "one primary button");
  await primary.click();
  await pg.waitForFunction(() => location.hash === "#/catalogo/nuevo");
  step("Catalog with no products: 'nothing yet' card with an illustration and a primary button to #/catalogo/nuevo");

  // 2) Catalog, no results
  pg = await open(nav, 1024, true);
  await go(pg, "catalogo", "#li-res .renglon-var, #li-res .fila-lista");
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
  step(
    "Catalog with a search that matches nothing: 'no results' card; 'Clear filters' resets the search and the rows return"
  );

  // 3) POS empty ticket
  await go(pg, "pos/nueva", "#pos-lineas");
  const ticket = pg.locator("#pos-lineas .vacio-amable");
  assert.equal((await ticket.locator("h3").innerText()).trim(), "The ticket is empty");
  step("Point of Sale: the empty ticket shows the friendly card");

  // 4) POS payment help
  await pg.click("#pos-pago-toggle");
  const help = pg
    .locator("#pos-metodos ~ *, .pos-pago-detalle")
    .locator('button.btn-ayuda[aria-label="Help: Payment method"]');
  assert.equal(await help.count(), 1, "help on the payment method");
  await help.click();
  const m = pg.locator(".modal[role=dialog]");
  await m.waitFor();
  const text = await m.locator(".modal-cuerpo").innerText();
  assert.ok(text.includes("Connected to"), text);
  assert.ok(/credit/i.test(text), text);
  await m.getByRole("button", { name: "Got it" }).click();
  step("POS payment method '?' opens a dialog that explains credit and has the 'Connected to' line");

  // 5) Customer form: inline error, focus, no toast
  await go(pg, "clientes/nuevo", "#cf-guardar");
  await pg.click("#cf-guardar");
  await pg.waitForSelector(".campo-error");
  assert.equal(await pg.locator("#cf-nombre").getAttribute("aria-invalid"), "true");
  const desc = await pg.locator("#cf-nombre").getAttribute("aria-describedby");
  assert.ok(desc && (await pg.locator("#" + desc).innerText()).length > 0, "described by the error line");
  assert.equal(await pg.evaluate(() => document.activeElement && document.activeElement.id), "cf-nombre");
  assert.equal(await pg.locator("#toasts .toast").count(), 0, "no toast");
  await pg.fill("#cf-nombre", "A");
  await pg.fill("#cf-nombre", "Ana");
  step("New customer: saving without a name shows .campo-error under the field, focuses it and shows no toast");

  // 6) Payments: a company with many debtors
  pg = await open(nav, 1024, false);
  const total: number = await pg.evaluate(() => {
    const D = LP.datos;
    const p = D.guardarProducto({
        nombre: "Test Juice",
        categoria: "General",
        aplicaSodaTax: false,
        variantes: [{ sabor: "", tamano: "12 ct", unidades: 12, oz: 0, precio: 1000, existencias: 500, activo: true }],
      }),
      v = p.variantes[0];
    for (let i = 0; i < 45; i++) {
      const c = D.guardarCliente({ nombre: "Debtor " + i, direccion: i + " Main St", telefono: "2155550101" });
      D.registrarVenta(
        {
          tipo: "venta",
          clienteId: c.id,
          lineas: [
            {
              productoId: p.id,
              varianteId: v.id,
              descripcion: p.nombre,
              cajas: 1,
              precio: 1000,
              unidades: v.unidades,
              oz: v.oz,
            },
          ],
        },
        null
      );
    }
    const owes = D.receivables();
    return D.clientes().filter((c: any) => owes(c.id).saldo > 0).length;
  });
  assert.ok(total > 40 && total <= 80, `two pages of debtors, there are ${total}`);
  await go(pg, "pagos", "#pd-lista .fila-lista");
  const shown = (): Promise<string[]> =>
    pg.locator("#pd-lista .fila-lista a").evaluateAll((l) => l.map((a) => a.getAttribute("href") ?? ""));
  const history = await pg.locator("#ph-lista").innerText();
  const first = await shown();
  await pg.locator("#pd-lista [data-pagina='1']").click();
  const second = await shown();
  assert.equal(first.length, 40);
  assert.equal(new Set([...first, ...second]).size, total, "nobody missing and nobody twice");
  assert.equal(await pg.locator("#ph-lista").innerText(), history, "the payment history stays on its page");
  await pg.locator("#pd-lista [data-cobrar]").first().click();
  await pg.locator("#rp-monto").waitFor();
  await pg.keyboard.press("Escape");
  step("Payments: " + total + " customers who owe come in two pages, and collecting works from the second");

  // 7) a customer who owes a sample ticket and a real one: the full balance is the real one's, and it saves
  //    (only with a catalog of its own do the sample tickets go to customers who are not samples)
  pg = await open(nav, 1024, true, true);
  const debt = await pg.evaluate(() => {
    const D = LP.datos;
    const sample = D.ventas().find((v: any) => v.demo && D.saldoVenta(v) > 0 && !D.cliente(v.clienteId).demo);
    const p = D.guardarProducto({
        nombre: "Test Juice",
        categoria: "General",
        aplicaSodaTax: false,
        variantes: [{ sabor: "", tamano: "12 ct", unidades: 12, oz: 0, precio: 1000, existencias: 5, activo: true }],
      }),
      v = p.variantes[0];
    const line = {
      productoId: p.id,
      varianteId: v.id,
      descripcion: p.nombre,
      cajas: 1,
      precio: 1000,
      unidades: 12,
      oz: 0,
    };
    const real = D.registrarVenta({ tipo: "venta", clienteId: sample.clienteId, lineas: [line] }, null).venta;
    return { customer: sample.clienteId, sample: sample.id, real: real.id, owedSample: D.saldoVenta(sample) };
  });
  await go(pg, "clientes/" + debt.customer, "button[data-a=pago]");
  await pg.click("button[data-a=pago]");
  await pg.locator("#rp-monto").waitFor();
  assert.equal(
    await pg.locator(`#rp-tickets [data-app="${debt.sample}"]`).count(),
    0,
    "the sample ticket is not offered"
  );
  await pg.click(".modal [data-monto=saldo]");
  await pg.click("#rp-guardar");
  await pg.waitForSelector(".modal #vp-papel", { timeout: 5000 });
  assert.deepEqual(
    await pg.evaluate((d) => [d.real, d.sample].map((id) => LP.datos.saldoVenta(LP.datos.venta(id))), debt),
    [0, debt.owedSample],
    "the real ticket is paid and the sample one stays as it was"
  );
  step("Record payment: with a sample ticket and a real one owed, the full balance pays the real one");

  // 8) narrow screens: help rows do not widen the page
  pg = await open(nav, 390, true);
  for (const r of ["inventario", "entregas", "clientes/nuevo", "config/numeracion"]) {
    await go(pg, r, "#contenido *");
    const width = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(width <= 0, `${r}: horizontal overflow of ${width}px`);
  }
  step("390px: Inventory, Deliveries, the customer form and Settings → Numbering do not overflow horizontally");

  await nav.close();
  assert.ok(!errors.length, `Console errors: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 console errors");
  console.log(`\nOK e2e_vacios: ${steps} steps`);
}

if (import.meta.main) {
  await main();
}
