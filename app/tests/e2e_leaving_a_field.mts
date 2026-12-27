/*
  tests/e2e_leaving_a_field.mts — forms help while they are being filled in, and everything that is tapped answers at once (Playwright + Chrome).
  Usage: node tests/e2e_leaving_a_field.mts
*/
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { indexPath } from "./helper_page.mts";

declare const LP: any; // page global of the app

const INIT =
  "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;";
const errors: string[] = [];
let steps = 0;
function step(t: string): void {
  steps += 1;
  console.log(`  ${String(steps).padStart(2)}. ${t}`);
}

async function open(nav: Browser, width: number, demo: boolean): Promise<Page> {
  const tap = width < 700;
  const ctx = await nav.newContext({
    viewport: { width: width, height: tap ? 844 : 768 },
    hasTouch: tap,
    isMobile: tap,
  });
  await ctx.addInitScript(INIT);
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

  // 1) The new customer form tidies up or complains when a field is left, without stealing the focus
  const pg = await open(nav, 1024, true);
  await go(pg, "clientes/nuevo", '[name="nombre"]');
  await pg.fill('[name="telefono"]', "(215) 555 0142");
  await pg.focus('[name="email"]');
  assert.equal(await pg.inputValue('[name="telefono"]'), "215-555-0142");
  await pg.fill('[name="email"]', "ana@");
  await pg.focus('[name="nombre"]');
  const email = pg.locator('[name="email"]');
  assert.equal(await email.getAttribute("aria-invalid"), "true");
  assert.equal(await pg.evaluate(() => (document.activeElement as HTMLInputElement).name), "nombre");
  step(
    "Leaving a field: the phone is written tidily, a wrong email is said at its field and the focus stays where the person went"
  );

  await email.fill("ana@x.com");
  assert.equal(await email.getAttribute("aria-invalid"), null);
  assert.equal(await pg.locator(".campo-error").count(), 0);
  step("The message goes as soon as the field changes");

  // 2) The message must not move the Save button while the mouse is pressing it
  await email.fill("ana@");
  await pg.click("#cf-guardar");
  assert.equal(await pg.evaluate(() => (document.activeElement as HTMLInputElement).name), "nombre");
  step("Pressing Save straight from a wrong field still saves or says what is missing: the click is not lost");

  // 3) A price typed with a decimal comma
  const price = await pg.evaluate(() => {
    const p = LP.datos.productos().find((x: any) => x.variantes.some((v: any) => v.activo));
    location.hash = "#/catalogo/" + p.id + "/editar";
    return p.id;
  });
  assert.ok(price);
  const field = pg.locator('#pf-var [data-i="0"][data-k="precio"]');
  await field.waitFor();
  await field.fill("12,50");
  await pg.focus('[name="nombre"]');
  assert.equal(await field.inputValue(), "12.50", "the person sees the amount that was understood");
  await field.fill("$1,234.5");
  await pg.focus('[name="nombre"]');
  assert.equal(await field.inputValue(), "1234.50");
  await field.fill("twelve");
  await pg.focus('[name="nombre"]');
  assert.equal(await field.getAttribute("aria-invalid"), "true");
  step('Amounts: "12,50" is $12.50 (never $1,250), "$1,234.5" is $1,234.50 and what is not an amount is said at once');

  // 4) What is tapped answers in the same instant: tabs, rows and tiles, not only buttons
  await go(pg, "inventario", ".pestanas button");
  const tab = pg.locator(".pestanas button").nth(1);
  const box = (await tab.boundingBox())!;
  await pg.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await pg.mouse.down();
  assert.match(await tab.evaluate((e) => getComputedStyle(e).filter), /brightness/);
  await pg.mouse.up();
  step("A tab shows it was pressed before anything else happens");

  assert.deepEqual(errors, []);
  await nav.close();
  console.log("OK e2e_leaving_a_field");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
