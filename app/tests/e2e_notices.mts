/*
  tests/e2e_notices.mts — Actions that used to give no feedback now say why (Playwright + Google Chrome). Sample data only.
  Usage: node tests/e2e_notices.mts
  Covers:
   - point of sale: Save, or "View ticket", with an empty ticket shows "Add at least one product to the ticket."
     (toast aviso); and Save takes you to the products
   - choosing a product: Add without a size or flavor says what is missing
   - new customer / new product: Save with required fields missing shows the error under the field (no toast)
   - the toast component: type classes and roles, bottom placement, dismiss on click, pause on hover, max 3, undo progress bar,
     and the top "sobre-modal" placement while a modal is open (never over the modal's buttons)
*/
import path from "node:path";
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

async function open(nav: Browser, view: [number, number]): Promise<Page> {
  const tap = view[0] < 700;
  const ctx = await nav.newContext({
    viewport: { width: view[0], height: view[1] },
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

/** The text of every toast on screen of one kind. */
function toasts(pg: Page, type: string): Promise<string[]> {
  return pg.evaluate(
    (t) => Array.from(document.querySelectorAll(`#toasts .toast.${t} .toast-texto`)).map((e) => e.textContent || ""),
    type
  );
}

const EMPTY = "Add at least one product to the ticket.";

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });

  let pg = await open(nav, [1194, 834]);
  await go(pg, "pos/nueva", "#pos-resultados");
  const sales = () => pg.evaluate(() => LP.datos.ventas().length),
    before = await sales();
  await pg.click("#pos-cobrar");
  assert.deepEqual(await toasts(pg, "aviso"), [EMPTY]);
  assert.equal(await pg.evaluate(() => document.activeElement!.id), "pos-q", "it takes you to the product search");
  await pg.focus("#pos-cobrar");
  await pg.keyboard.press("Enter");
  assert.deepEqual(await toasts(pg, "aviso"), [EMPTY], "repeated taps show one toast");
  assert.equal(await sales(), before, "nothing is saved");
  step("POS: saving an empty ticket, by tap or keyboard, says what is missing and goes to the product search");

  await pg.evaluate(() => {
    const c = LP.datos.config();
    c.modoToquePos = "tradicional"; // a tap adds one unit
    LP.datos.guardarConfig(c);
  });
  await pg.locator("#pos-resultados .renglon-var").nth(1).click();
  await pg.waitForTimeout(300);
  await pg.evaluate(() => document.getElementById("toasts")!.replaceChildren());
  await pg.locator("#pos-cobrar").click({ trial: true });
  assert.deepEqual(await toasts(pg, "aviso"), []);
  step("POS: with a product in the ticket there is no empty-ticket toast");

  pg = await open(nav, [375, 812]);
  await go(pg, "pos/nueva", "#pos-resultados");
  await pg.click("[data-a=ver-carrito]");
  await pg.waitForTimeout(150);
  assert.deepEqual(await toasts(pg, "aviso"), [EMPTY]);
  await pg.click("#pos-cobrar");
  assert.equal(await pg.getAttribute("#pos", "data-vista"), "productos", "on a phone it goes back to the products");
  step(
    "POS (narrow): 'View ticket' with nothing in the ticket shows the same toast, and saving goes back to the products"
  );

  // ---- Buttons that say what is missing instead of staying off ----
  pg = await open(nav, [1194, 834]);
  await pg.evaluate(() => {
    const several = LP.datos.productos().find((p: any) => p.variantes.length > 1);
    LP.comun.variantSelector(several, { alAgregar: () => ((window as any).added = true) });
  });
  await pg.click("#sv-agregar");
  assert.equal(await pg.getAttribute("#sv-falta", "role"), "alert");
  assert.ok(
    await pg.evaluate(() => document.activeElement!.matches("[data-g], [data-v]")),
    "focus on the first choice"
  );
  assert.ok(!(await pg.evaluate(() => (window as any).added)));
  step("Choosing a product: Add with no size or flavor says so and goes to the first choice");

  pg = await open(nav, [1194, 834]);
  await go(pg, "clientes/nuevo", "#cf-guardar");
  await pg.click("#cf-guardar");
  await pg.waitForTimeout(150);
  assert.deepEqual(await toasts(pg, "aviso"), [], "a field error is shown under the field, not as a toast");
  assert.ok(await pg.locator(".campo-error").first().isVisible(), "the inline error is shown");
  step("New customer: Save with the name missing shows the inline error under the field and no toast");

  await go(pg, "catalogo/nuevo", "[data-a=guardar]");
  await pg.evaluate(() => document.getElementById("toasts")!.replaceChildren());
  await pg.click("[data-a=guardar]");
  await pg.waitForTimeout(150);
  assert.deepEqual(await toasts(pg, "aviso"), [], "a field error is shown under the field, not as a toast");
  assert.ok(await pg.locator(".campo-error").first().isVisible(), "the inline error is shown");
  step("New product: Save with the name missing shows the inline error under the field and no toast");

  // ---- The toast component itself ----
  pg = await open(nav, [1024, 768]);
  const clear = () => pg.evaluate(() => document.getElementById("toasts")!.replaceChildren());
  const howMany = () => pg.locator("#toasts .toast:not(.saliendo)").count();
  await pg.evaluate(() => {
    for (const t of ["ok", "info", "aviso", "peligro"]) LP.ui.toast("Mensaje " + t, { tipo: t, ms: 60000 });
  });
  for (const [t, role, closing] of [
    ["ok", "status", false],
    ["info", "status", false],
    ["aviso", "alert", true],
    ["peligro", "alert", true],
  ] as const) {
    // the 4 toasts above: only the last 3 stay, so check the type contract with one toast at a time
    await clear();
    await pg.evaluate((x) => LP.ui.toast("Mensaje " + x, { tipo: x }), t);
    const el = pg.locator(`#toasts .toast.${t}`);
    assert.equal(await el.count(), 1, `one .toast.${t}`);
    assert.equal(await el.getAttribute("role"), role, `${t} role`);
    assert.equal((await el.locator(".toast-cerrar").count()) === 1, closing, `${t} close button`);
    assert.equal(await el.locator(".toast-ic svg.ic").count(), 1, `${t} has its icon`);
    const color = await el.evaluate(
      (e) => getComputedStyle(e).borderLeftWidth + " " + getComputedStyle(e).borderLeftColor
    );
    assert.match(color, /^4px /, `${t} has a 4px coloured left edge`);
  }
  step(
    "Toast types: ok / info / aviso / peligro have their class, role, icon and 4px edge; close button only on aviso and peligro"
  );

  await clear();
  await pg.evaluate(() => LP.ui.toast("Abajo", { tipo: "ok" }));
  const box = (await pg.locator("#toasts .toast").boundingBox())!;
  assert.ok(box.y > 768 / 2, "bottom placement");
  assert.ok(Math.abs(box.x + box.width / 2 - 512) < 2, "centred");
  assert.ok(box.width <= 421, "max width 420px");
  assert.ok(box.y + box.height <= 768, "inside the screen");
  step("Toast sits at the bottom centre, at most 420px wide");

  await pg.locator("#toasts .toast").click();
  await pg.waitForSelector("#toasts .toast", { state: "detached", timeout: 2000 });
  step("Click on the card dismisses it");

  await clear();
  await pg.evaluate(() => LP.ui.toast("Con pausa", { ms: 700 }));
  await pg.locator("#toasts .toast").hover();
  await pg.waitForTimeout(1400);
  assert.equal(await howMany(), 1, "hovering pauses the timer: still visible after the duration");
  await pg.mouse.move(5, 5);
  await pg.waitForSelector("#toasts .toast", { state: "detached", timeout: 2500 });
  step("Hovering pauses the auto-hide timer; leaving resumes it and the toast goes");

  await clear();
  await pg.evaluate(() => {
    for (const n of [1, 2, 3, 4]) LP.ui.toast("Aviso " + n, { ms: 60000 });
  });
  await pg.waitForTimeout(300);
  assert.deepEqual(
    await pg.evaluate(() => [...document.querySelectorAll("#toasts .toast .toast-texto")].map((e) => e.textContent)),
    ["Aviso 2", "Aviso 3", "Aviso 4"],
    "max 3: the oldest left, the newest is last (bottom)"
  );
  step("At most 3 toasts: a 4th makes the oldest leave; newest is last in the stack");

  await clear();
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
  step("Undo toast shows a progress bar and runs Undo; titulo and accion {texto, fn} work");

  await clear();
  await pg.evaluate(() => void LP.ui.confirmar("Delete?"));
  await pg.waitForSelector(".modal");
  await pg.evaluate(() => LP.ui.toast("Sobre el modal", { tipo: "aviso", ms: 60000 }));
  assert.equal(await pg.evaluate(() => document.getElementById("toasts")!.classList.contains("sobre-modal")), true);
  const t = (await pg.locator("#toasts .toast").boundingBox())!;
  assert.ok(t.y < 80, "toast is at the top while a modal is open");
  const buttons = await pg.locator(".modal button").evaluateAll((bs) =>
    bs.map((b) => {
      const r = b.getBoundingClientRect();
      return { y: r.y, h: r.height, x: r.x, w: r.width };
    })
  );
  for (const b of buttons)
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
  await clear();
  await pg.waitForSelector(".modal", { state: "detached" });
  await pg.evaluate(() => LP.ui.toast("Sin modal"));
  assert.equal(await pg.evaluate(() => document.getElementById("toasts")!.classList.contains("sobre-modal")), false);
  step(
    "With a modal open the stack goes to the top (.sobre-modal), above the modal layer and clear of its buttons; back to the bottom after"
  );

  await clear();
  await pg.emulateMedia({ reducedMotion: "reduce" });
  await pg.evaluate(() => LP.ui.toast("Quieto", { deshacer: () => {} }));
  assert.equal(await pg.locator("#toasts .toast .toast-barra").count(), 0, "no progress bar with reduced motion");
  await pg.locator("#toasts .toast-texto").click();
  assert.equal(await pg.locator("#toasts .toast").count(), 0, "reduced motion: removed at once, no exit animation");
  step("Reduced motion: no progress bar and the toast is removed instantly");

  pg = await open(nav, [390, 844]);
  await pg.evaluate(() => LP.ui.toast("Telefono", { tipo: "info" }));
  const tel = (await pg.locator("#toasts .toast").boundingBox())!;
  const bottomBar = await pg.evaluate(() => {
    const b = document.querySelector(".barra-inferior");
    return b ? b.getBoundingClientRect().y : 844;
  });
  assert.ok(tel.y + tel.height <= bottomBar, "on a phone the toast sits above the bottom bar");
  step("Phone: the toast sits above the bottom bar");

  // iPad portrait and landscape: in the Point of Sale the stack stays over the products pane, never over the pay button
  for (const [w, h] of [
    [768, 1024],
    [820, 1180],
    [1024, 768],
  ] as const) {
    pg = await open(nav, [w, h]);
    await pg.evaluate(() => {
      location.hash = "#/pos";
    });
    await pg.waitForSelector("#pos-cobrar");
    await pg.evaluate(() => LP.ui.toast("Added: 1 × Cola soda 355 ml cans Original 24 ct", { tipo: "ok" }));
    const t = (await pg.locator("#toasts .toast").boundingBox())!;
    const collect = (await pg.locator("#pos-cobrar").boundingBox())!;
    assert.ok(
      t.x + t.width <= collect.x || t.y + t.height <= collect.y,
      `${w}x${h}: the toast must not cover the pay button`
    );
    assert.ok(t.width >= 260, `${w}x${h}: the toast keeps a readable width (${t.width}px)`);
    step(`${w}x${h} POS: the toast stays clear of the pay button`);
  }

  await nav.close();
  assert.ok(!errors.length, `Console errors: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 console errors");
  console.log(`\nOK e2e_avisos: ${steps} steps`);
}

if (import.meta.main) {
  await main();
}
