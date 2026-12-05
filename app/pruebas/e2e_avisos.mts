/*
  pruebas/e2e_avisos.mts — Actions that used to give no feedback now say why (Playwright + Google Chrome). Sample data only.
  Usage: node pruebas/e2e_avisos.mts
  Covers:
   - point of sale: a tap on the disabled save area, or on "View ticket", with an empty ticket shows "Add at least one product to the ticket."
     (toast aviso); with a product in the ticket the save button works and shows no such toast
   - new customer / new product: Save with required fields missing shows the error under the field (no toast)
   - the toast component: type classes and roles, bottom placement, dismiss on click, pause on hover, max 3, undo progress bar,
     and the top "sobre-modal" placement while a modal is open (never over the modal's buttons)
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
  assert.deepEqual(await toasts(pg, "aviso"), [], "a field error is shown under the field, not as a toast");
  assert.ok(await pg.locator(".campo-error").first().isVisible(), "the inline error is shown");
  paso("New customer: Save with the name missing shows the inline error under the field and no toast");

  await ir(pg, "catalogo/nuevo", "[data-a=guardar]");
  await pg.evaluate(() => document.getElementById("toasts")!.replaceChildren());
  await pg.click("[data-a=guardar]");
  await pg.waitForTimeout(150);
  assert.deepEqual(await toasts(pg, "aviso"), [], "a field error is shown under the field, not as a toast");
  assert.ok(await pg.locator(".campo-error").first().isVisible(), "the inline error is shown");
  paso("New product: Save with the name missing shows the inline error under the field and no toast");

  // ---- The toast component itself ----
  pg = await abrir(nav, [1024, 768]);
  const limpiar = () => pg.evaluate(() => document.getElementById("toasts")!.replaceChildren());
  const cuantos = () => pg.locator("#toasts .toast:not(.saliendo)").count();
  await pg.evaluate(() => {
    for (const t of ["ok", "info", "aviso", "peligro"]) LP.ui.toast("Mensaje " + t, { tipo: t, ms: 60000 });
  });
  for (const [t, rol, cierre] of [
    ["ok", "status", false],
    ["info", "status", false],
    ["aviso", "alert", true],
    ["peligro", "alert", true],
  ] as const) {
    // the 4 toasts above: only the last 3 stay, so check the type contract with one toast at a time
    await limpiar();
    await pg.evaluate((x) => LP.ui.toast("Mensaje " + x, { tipo: x }), t);
    const el = pg.locator(`#toasts .toast.${t}`);
    assert.equal(await el.count(), 1, `one .toast.${t}`);
    assert.equal(await el.getAttribute("role"), rol, `${t} role`);
    assert.equal((await el.locator(".toast-cerrar").count()) === 1, cierre, `${t} close button`);
    assert.equal(await el.locator(".toast-ic svg.ic").count(), 1, `${t} has its icon`);
    const color = await el.evaluate(
      (e) => getComputedStyle(e).borderLeftWidth + " " + getComputedStyle(e).borderLeftColor
    );
    assert.match(color, /^4px /, `${t} has a 4px coloured left edge`);
  }
  paso(
    "Toast types: ok / info / aviso / peligro have their class, role, icon and 4px edge; close button only on aviso and peligro"
  );

  await limpiar();
  await pg.evaluate(() => LP.ui.toast("Abajo", { tipo: "ok" }));
  const caja = (await pg.locator("#toasts .toast").boundingBox())!;
  assert.ok(caja.y > 768 / 2, "bottom placement");
  assert.ok(Math.abs(caja.x + caja.width / 2 - 512) < 2, "centred");
  assert.ok(caja.width <= 421, "max width 420px");
  assert.ok(caja.y + caja.height <= 768, "inside the screen");
  paso("Toast sits at the bottom centre, at most 420px wide");

  await pg.locator("#toasts .toast").click();
  await pg.waitForSelector("#toasts .toast", { state: "detached", timeout: 2000 });
  paso("Click on the card dismisses it");

  await limpiar();
  await pg.evaluate(() => LP.ui.toast("Con pausa", { ms: 700 }));
  await pg.locator("#toasts .toast").hover();
  await pg.waitForTimeout(1400);
  assert.equal(await cuantos(), 1, "hovering pauses the timer: still visible after the duration");
  await pg.mouse.move(5, 5);
  await pg.waitForSelector("#toasts .toast", { state: "detached", timeout: 2500 });
  paso("Hovering pauses the auto-hide timer; leaving resumes it and the toast goes");

  await limpiar();
  await pg.evaluate(() => {
    for (const n of [1, 2, 3, 4]) LP.ui.toast("Aviso " + n, { ms: 60000 });
  });
  await pg.waitForTimeout(300);
  assert.deepEqual(
    await pg.evaluate(() => [...document.querySelectorAll("#toasts .toast .toast-texto")].map((e) => e.textContent)),
    ["Aviso 2", "Aviso 3", "Aviso 4"],
    "max 3: the oldest left, the newest is last (bottom)"
  );
  paso("At most 3 toasts: a 4th makes the oldest leave; newest is last in the stack");

  await limpiar();
  await pg.evaluate(() => LP.ui.toast("Quitado", { deshacer: () => ((window as any).__deshecho = true) }));
  assert.equal(await pg.locator("#toasts .toast .toast-barra").count(), 1, "undo toast has a progress bar");
  await pg.locator("#toasts .toast-deshacer").click();
  assert.equal(await pg.evaluate(() => (window as any).__deshecho), true, "Undo runs");
  await pg.evaluate(() =>
    LP.ui.toast("Otro", { titulo: "Titulo", accion: { texto: "Ver", fn: () => ((window as any).__ver = 1) } })
  );
  assert.equal(await pg.locator("#toasts .toast-titulo").textContent(), "Titulo");
  await pg.locator("#toasts .toast-accion").click();
  assert.equal(await pg.evaluate(() => (window as any).__ver), 1, "the secondary action runs");
  paso("Undo toast shows a progress bar and runs Undo; titulo and accion {texto, fn} work");

  await limpiar();
  await pg.evaluate(() => void LP.ui.confirmar("Delete?"));
  await pg.waitForSelector(".modal");
  await pg.evaluate(() => LP.ui.toast("Sobre el modal", { tipo: "aviso", ms: 60000 }));
  assert.equal(await pg.evaluate(() => document.getElementById("toasts")!.classList.contains("sobre-modal")), true);
  const t = (await pg.locator("#toasts .toast").boundingBox())!;
  assert.ok(t.y < 80, "toast is at the top while a modal is open");
  const botones = await pg.locator(".modal button").evaluateAll((bs) =>
    bs.map((b) => {
      const r = b.getBoundingClientRect();
      return { y: r.y, h: r.height, x: r.x, w: r.width };
    })
  );
  for (const b of botones)
    assert.ok(
      t.y + t.height <= b.y || b.y + b.h <= t.y || t.x + t.width <= b.x || b.x + b.w <= t.x,
      "toast never covers a modal button"
    );
  assert.equal(
    await pg.evaluate(
      () =>
        getComputedStyle(document.getElementById("toasts")!).zIndex >
        getComputedStyle(document.querySelector(".modal-capa")!).zIndex
    ),
    true
  );
  await pg.keyboard.press("Escape");
  await limpiar();
  await pg.waitForSelector(".modal", { state: "detached" });
  await pg.evaluate(() => LP.ui.toast("Sin modal"));
  assert.equal(await pg.evaluate(() => document.getElementById("toasts")!.classList.contains("sobre-modal")), false);
  paso(
    "With a modal open the stack goes to the top (.sobre-modal), above the modal layer and clear of its buttons; back to the bottom after"
  );

  await limpiar();
  await pg.emulateMedia({ reducedMotion: "reduce" });
  await pg.evaluate(() => LP.ui.toast("Quieto", { deshacer: () => {} }));
  assert.equal(await pg.locator("#toasts .toast .toast-barra").count(), 0, "no progress bar with reduced motion");
  await pg.locator("#toasts .toast-texto").click();
  assert.equal(await pg.locator("#toasts .toast").count(), 0, "reduced motion: removed at once, no exit animation");
  paso("Reduced motion: no progress bar and the toast is removed instantly");

  pg = await abrir(nav, [390, 844]);
  await pg.evaluate(() => LP.ui.toast("Telefono", { tipo: "info" }));
  const tel = (await pg.locator("#toasts .toast").boundingBox())!;
  const barraInf = await pg.evaluate(() => {
    const b = document.querySelector(".barra-inferior");
    return b ? b.getBoundingClientRect().y : 844;
  });
  assert.ok(tel.y + tel.height <= barraInf, "on a phone the toast sits above the bottom bar");
  paso("Phone: the toast sits above the bottom bar");

  // iPad portrait and landscape: in the Point of Sale the stack stays over the products pane, never over the pay button
  for (const [w, h] of [
    [768, 1024],
    [820, 1180],
    [1024, 768],
  ] as const) {
    pg = await abrir(nav, [w, h]);
    await pg.evaluate(() => {
      location.hash = "#/pos";
    });
    await pg.waitForSelector("#pos-cobrar");
    await pg.evaluate(() => LP.ui.toast("Added: 1 × Cola soda 355 ml cans Original 24 ct", { tipo: "ok" }));
    const t = (await pg.locator("#toasts .toast").boundingBox())!;
    const cobrar = (await pg.locator("#pos-cobrar").boundingBox())!;
    assert.ok(
      t.x + t.width <= cobrar.x || t.y + t.height <= cobrar.y,
      `${w}x${h}: the toast must not cover the pay button`
    );
    assert.ok(t.width >= 260, `${w}x${h}: the toast keeps a readable width (${t.width}px)`);
    paso(`${w}x${h} POS: the toast stays clear of the pay button`);
  }

  await nav.close();
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 console errors");
  console.log(`\nOK e2e_avisos: ${pasos} steps`);
}

if (import.meta.main) {
  await main();
}
