/*
  pruebas/e2e_pos.mts — Point of sale layout (Playwright + Google Chrome). Sample data only (LP.ejemplo, fixed seed); nothing leaves the machine.
  Usage: node pruebas/e2e_pos.mts [index|dist]
  Covers:
   - the side menu is a user toggle, never forced by the POS: it is visible by default on the POS (iPad 1194x834 and 1024x768), "Hide menu" (#btn-ocultar-barra)
     collapses it, and the preference survives route changes and reloads; "Show menu" (#btn-mostrar-barra) brings it back with the content at the same offset
   - the "Show menu" button, with the menu hidden: pinned top left in the header (>= 44x44, inside the viewport), it overlaps neither the title, the sync state, the header
     actions nor the two POS panels; focus moves between the hide and show buttons
   - the narrow-screen drawer (375x812), opened by "More" (#btn-mas-menu) or by the header menu button: aria-expanded toggles, focus moves in, Tab and Shift+Tab stay
     trapped in #barra, the page behind (#principal and the bottom bar) is inert, Escape or a click on the backdrop (#cajon-fondo) closes it and gives the focus back to the opener
   - the accessibility entry point is reachable by keyboard from the POS: Settings > Accessibility from the menu (desktop with the menu visible, desktop with the menu
     hidden through the "Show menu" button, narrow screens through the drawer); a profile without Settings gets the #a11y-abrir button in the menu (hidden otherwise)
   - the header keeps the title, sync state and "Clear" on the POS; the seller selector is inside the menu
   - "New mode" (default): a tap on a product opens the quantity chooser; "Traditional method": a tap adds one unit, a second tap adds one more
   - the ticket-line editor (both modes): quantity and price with the permission, price read-only without it, remove, Enter confirms, Escape cancels, focus returns
   - a new customer from the POS picker becomes the ticket's customer and the cart survives; without clientes:editar the action is not offered
   - the total box stays in view with 30 lines in the cart (1194x834 and 1024x768); the ticket list scrolls on its own
   - a catalogue of 1,000 presentations renders a page of rows, not a thousand nodes
   - narrow screen (375x812): products view with a bar (count + total) → ticket view → back
   - payment: a new ticket starts on credit (collapsed summary says so), expanding shows the methods; credit sale is saved unpaid and the balance grows;
     cash-only customers start on cash; quotes ignore payment; a stored draft keeps its method; an edited sale stays a credit sale
   - Personalize → Views: the tap-mode option is saved
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "playwright";
import { rutaIndex } from "./ayuda_pagina.mts";
import { elegirMetodo } from "./pos_ayuda.mts";

declare const LP: any; // page global of the app

const RAIZ = path.resolve(import.meta.dirname, "..");
const INIT =
  "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;";
const errores: string[] = [];
let pasos = 0;
let CAP = "";

type Caja = { x: number; y: number; width: number; height: number };

function paso(t: string): void {
  pasos += 1;
  console.log(`  ${String(pasos).padStart(2)}. ${t}`);
}

async function caja(l: Locator): Promise<Caja> {
  return (await l.boundingBox())!;
}

async function abrir(
  nav: Browser,
  url: string,
  vista: [number, number] = [1194, 834],
  init = ""
): Promise<{ ctx: BrowserContext; pg: Page }> {
  const toque = vista[0] < 700;
  const ctx = await nav.newContext({
    viewport: { width: vista[0], height: vista[1] },
    hasTouch: toque,
    isMobile: toque,
  });
  await ctx.addInitScript(INIT + init);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(`consola ${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errores.push(`error de página: ${e}`));
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  await pg.evaluate(() => LP.datos.cargarDemo());
  return { ctx, pg };
}

async function ir(pg: Page, ruta: string, esperar: string | null = "#pos-resultados"): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, ruta);
  if (esperar) {
    await pg.waitForSelector(esperar);
  }
  await pg.waitForTimeout(150);
}

async function tradicional(pg: Page): Promise<void> {
  await pg.evaluate(() => {
    const c = LP.datos.config();
    c.modoToquePos = "tradicional";
    LP.datos.guardarConfig(c);
  });
}

/** Behaves like a profile without those permissions (the POS asks LP.permisos.puede on every use). */
async function sinPermisos(pg: Page, ...negados: string[]): Promise<void> {
  await pg.evaluate((n) => {
    const f = LP.permisos.puede;
    LP.permisos.puede = (a: string) => n.indexOf(a) < 0 && f(a);
  }, negados);
}

function idsVentas(pg: Page): Promise<string[]> {
  return pg.evaluate(() => LP.datos.ventas().map((v: any) => v.id));
}

/** The sale (or quote) saved since `antes` (a list of ids). */
function ventaNueva(pg: Page, antes: string[]): Promise<any> {
  return pg.evaluate((a) => {
    const v = LP.datos.ventas().filter((v: any) => a.indexOf(v.id) < 0)[0];
    return v
      ? { id: v.id, tipo: v.tipo, total: v.total, estado: LP.datos.estadoPago(v), pagado: LP.datos.pagadoVenta(v.id) }
      : null;
  }, antes);
}

function borrador(pg: Page): Promise<any> {
  return pg.evaluate(() => LP.datos.meta("borradorPOS"));
}

function menuVisible(pg: Page): Promise<boolean> {
  return pg.evaluate(() => {
    const r = document.getElementById("barra")!.getBoundingClientRect();
    const v = getComputedStyle(document.getElementById("barra")!).visibility;
    return r.right > 1 && v !== "hidden";
  });
}

/** True when two bounding boxes overlap. */
function cruza(a: Caja, b: Caja): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

const principalIzq = (pg: Page): Promise<number> =>
  pg.evaluate(() => document.getElementById("principal")!.getBoundingClientRect().left);

/** Presses Tab from the very top of the page until the focus is on `selector`; fails if it is not reached in `maximo` presses. */
async function tabHasta(pg: Page, selector: string, maximo = 40): Promise<void> {
  await pg.evaluate(() => {
    const t = document.createElement("span");
    t.tabIndex = -1;
    document.body.prepend(t);
    t.focus();
    t.remove();
  }); // sequential focus starts at the top of the page
  for (let _ = 0; _ < maximo; _++) {
    await pg.keyboard.press("Tab");
    if (await pg.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), selector)) {
      return;
    }
  }
  assert.fail(
    `Tab never reached ${selector} in ${maximo} presses (focus: ${await pg.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName))})`
  );
}

/** Like tabHasta, but continues from the element that has the focus now. */
async function tabSiguienteHasta(pg: Page, selector: string, maximo = 40): Promise<void> {
  for (let _ = 0; _ < maximo; _++) {
    if (await pg.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), selector)) {
      return;
    }
    await pg.keyboard.press("Tab");
  }
  assert.fail(`Tab never reached ${selector} in ${maximo} presses`);
}

/** From a menu that is open: keyboard to Settings, then to its Accessibility section, which opens. */
async function alcanzarAccesibilidad(pg: Page): Promise<void> {
  await tabSiguienteHasta(pg, "#nav-lateral a[href='#/config']");
  await pg.keyboard.press("Enter");
  await pg.waitForFunction(() => location.hash.indexOf("#/config") === 0);
  // The Settings screen renders after the hash changes: a Tab pressed before its section list exists walks the old page.
  await pg.waitForSelector(".cfg-nav a[href='#/config/accesibilidad']");
  // Keep tabbing from the Settings link that has the focus (the sidebar comes before the page content): still asserts the section
  // is reachable by keyboard, without counting the header's buttons (a new one, like "?", must not eat the budget).
  await tabSiguienteHasta(pg, ".cfg-nav a[href='#/config/accesibilidad']");
  await pg.keyboard.press("Enter");
  await pg.waitForSelector("#sec-accesibilidad .a11y-panel");
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  // ------------------------------------------------------------ 1) menu stays visible by default on POS, user toggle applies across all routes
  for (const vista of [
    [1194, 834],
    [1024, 768],
  ] as [number, number][]) {
    const { ctx, pg } = await abrir(nav, url, vista);
    await ir(pg, "inicio", null);
    await pg.waitForTimeout(300);
    assert.ok(await menuVisible(pg), "the menu shows on Home");
    const anchoMenu = await principalIzq(pg);
    assert.ok(
      anchoMenu > 100 &&
        (await pg.locator("#btn-ocultar-barra").isVisible()) &&
        !(await pg.locator("#btn-mostrar-barra").isVisible())
    );
    await ir(pg, "pos/nueva");
    assert.ok(await menuVisible(pg), "opening POS from Home keeps the menu visible until the user hides it");
    assert.equal(await principalIzq(pg), anchoMenu);
    await pg.click("#btn-ocultar-barra");
    await pg.waitForTimeout(250);
    assert.ok(!(await menuVisible(pg)), "clicking hide collapses the sidebar");
    assert.equal(await principalIzq(pg), 0);
    assert.ok(await pg.locator("#btn-mostrar-barra").isVisible());
    const cj = await caja(pg.locator("#btn-mostrar-barra"));
    assert.ok(cj.width >= 44 && cj.height >= 44, JSON.stringify(cj));
    assert.ok(
      cj.x >= 0 && cj.y >= 0 && cj.x + cj.width <= vista[0] && cj.y + cj.height <= vista[1],
      JSON.stringify(["inside the viewport", cj])
    );
    assert.ok(cj.x < 40 && cj.y < 20, JSON.stringify(["pinned top left, in the header", cj]));
    const enc = await caja(pg.locator(".encabezado"));
    assert.ok(cj.y >= enc.y && cj.y + cj.height <= enc.y + enc.height, JSON.stringify(["inside the header", cj, enc]));
    for (const sel of ["#titulo", "#subtitulo", "#acciones-encabezado", "#chip-estado"]) {
      const otro = await caja(pg.locator(sel));
      assert.ok(!cruza(cj, otro), JSON.stringify([`the show button overlaps ${sel}`, cj, otro]));
    }
    assert.ok(
      cj.x + cj.width <= (await caja(pg.locator("#titulo"))).x,
      JSON.stringify(["the title starts after the button", cj])
    );
    const izq = await caja(pg.locator(".pos-izq"));
    const der = await caja(pg.locator(".pos-derecha"));
    assert.ok(
      !cruza(cj, izq) && !cruza(cj, der),
      JSON.stringify(["the show button overlaps a POS panel", cj, izq, der])
    );
    assert.ok(der.x > izq.x + izq.width - 1 && der.x + der.width <= vista[0], JSON.stringify([izq, der]));
    paso(`[${vista[0]}x${vista[1]}] Sidebar stays open on POS by default; hiding uses full width cleanly`);
    await ir(pg, "ventas", null);
    await pg.waitForTimeout(300);
    assert.ok(!(await menuVisible(pg)) && (await pg.locator("#btn-mostrar-barra").isVisible()));
    assert.equal(await principalIzq(pg), 0);
    await ir(pg, "inicio", null);
    await pg.waitForTimeout(300);
    assert.ok(!(await menuVisible(pg)));
    await pg.reload();
    await pg.waitForSelector("body.listo");
    assert.ok(!(await menuVisible(pg)), "hidden preference persists across routes and reloads");
    await pg.click("#btn-mostrar-barra");
    await pg.waitForTimeout(250);
    assert.ok((await menuVisible(pg)) && (await principalIzq(pg)) === anchoMenu);
    paso(`[${vista[0]}x${vista[1]}] Sidebar toggle persists across all routes and restores cleanly`);
    await ctx.close();
  }

  // ------------------------------------------------------------ 2) header + navigation checks on desktop & narrow drawer focus
  {
    const { ctx, pg } = await abrir(nav, url);
    await ir(pg, "pos/nueva");
    assert.ok(
      (await pg.locator("#titulo").isVisible()) &&
        (await pg.locator("#chip-estado").isVisible()) &&
        (await pg.locator("#acciones-encabezado [data-a=vaciar]").isVisible())
    );
    assert.ok((await pg.locator("#vendedor-actual").isVisible()) && !(await pg.locator("#a11y-abrir").isVisible()));
    await pg.click("#btn-ocultar-barra");
    await pg.waitForTimeout(200);
    assert.equal(await pg.evaluate(() => document.activeElement!.id), "btn-mostrar-barra");
    await pg.click("#btn-mostrar-barra");
    await pg.waitForTimeout(200);
    assert.ok((await menuVisible(pg)) && (await pg.evaluate(() => document.activeElement!.id)) === "btn-ocultar-barra");
    await pg.locator("#nav-lateral a[href='#/clientes']").click();
    await pg.waitForTimeout(400);
    assert.ok((await pg.evaluate(() => location.hash)) === "#/clientes" && (await menuVisible(pg)));
    paso("Header toggle moves focus cleanly between show/hide buttons and navigation keeps user state");
    await ctx.close();
  }

  // the narrow drawer has two openers: "More" in the bottom bar and the menu button in the header
  for (const opener of ["#btn-mas-menu", "#btn-mostrar-barra"]) {
    const { ctx, pg } = await abrir(nav, url, [375, 812]);
    await ir(pg, "pos/nueva");
    const b = pg.locator(opener);
    assert.ok((await b.isVisible()) && (await b.getAttribute("aria-expanded")) === "false" && !(await menuVisible(pg)));
    await b.click();
    await pg.waitForTimeout(350);
    assert.ok((await b.getAttribute("aria-expanded")) === "true" && (await menuVisible(pg)));
    assert.ok(
      await pg.evaluate(() => document.getElementById("barra")!.contains(document.activeElement)),
      "the focus moves into the drawer"
    );
    assert.ok(
      await pg.evaluate(
        () =>
          (document.getElementById("principal") as any).inert &&
          (document.getElementById("barra-inferior") as any).inert
      ),
      "the POS and the bottom bar behind the drawer are inert"
    );
    for (let _ = 0; _ < 14; _++) {
      // Tab stays inside the drawer
      await pg.keyboard.press("Tab");
      assert.ok(
        await pg.evaluate(() => document.getElementById("barra")!.contains(document.activeElement)),
        "Tab left the drawer"
      );
    }
    for (let _ = 0; _ < 14; _++) {
      // and so does Shift+Tab
      await pg.keyboard.press("Shift+Tab");
      assert.ok(
        await pg.evaluate(() => document.getElementById("barra")!.contains(document.activeElement)),
        "Shift+Tab left the drawer"
      );
    }
    await pg.keyboard.press("Escape");
    await pg.waitForTimeout(350);
    assert.ok((await b.getAttribute("aria-expanded")) === "false" && !(await menuVisible(pg)));
    assert.ok(
      await pg.evaluate((s) => document.activeElement!.matches(s), opener),
      "the focus goes back to the opener"
    );
    assert.ok(
      await pg.evaluate(
        () =>
          !(document.getElementById("principal") as any).inert &&
          !(document.getElementById("barra-inferior") as any).inert
      ),
      "the page is usable again"
    );
    paso(
      `Narrow drawer opened by ${opener}: aria-expanded, focus into the drawer, Tab and Shift+Tab trapped, page inert, Escape closes it and returns the focus`
    );
    await b.click();
    await pg.waitForTimeout(350);
    assert.ok(await menuVisible(pg));
    await pg.locator("#cajon-fondo").click({ position: { x: 360, y: 400 } });
    await pg.waitForTimeout(350);
    assert.ok(
      !(await menuVisible(pg)) && (await b.getAttribute("aria-expanded")) === "false",
      "a click on the backdrop closes the drawer"
    );
    assert.ok(
      await pg.evaluate((s) => document.activeElement!.matches(s), opener),
      "the focus goes back to the opener after the backdrop click"
    );
    assert.ok(
      await pg.evaluate(() => !(document.getElementById("principal") as any).inert),
      "the page is usable again"
    );
    paso(
      `Narrow drawer opened by ${opener}: a click on the backdrop closes it, returns the focus to the opener and un-inerts the page`
    );
    await ctx.close();
  }

  // ------------------------------------------------------------ 2b) the accessibility entry point is reachable by keyboard from the POS
  // (profiles with Settings reach it as Settings > Accessibility; the button in the menu is only for profiles without Settings)
  for (const vista of [
    [1194, 834],
    [1024, 768],
  ] as [number, number][]) {
    const { ctx, pg } = await abrir(nav, url, vista);
    await ir(pg, "pos/nueva");
    assert.ok(
      (await pg.locator("#a11y-abrir").count()) === 1 && !(await pg.locator("#a11y-abrir").isVisible()),
      "a profile with Settings does not get the menu button"
    );
    await tabHasta(pg, "#btn-ocultar-barra");
    await alcanzarAccesibilidad(pg);
    paso(
      `[${vista[0]}x${vista[1]}] Menu visible: Tab reaches Settings and then Settings > Accessibility from the POS, and the panel opens`
    );
    await ir(pg, "pos/nueva");
    await pg.click("#btn-ocultar-barra");
    await pg.waitForTimeout(250);
    assert.ok(!(await menuVisible(pg)));
    await tabHasta(pg, "#btn-mostrar-barra"); // while hidden the menu is not focusable: the show button is the way in
    await pg.keyboard.press("Enter");
    await pg.waitForTimeout(250);
    assert.ok((await menuVisible(pg)) && (await pg.evaluate(() => document.activeElement!.id)) === "btn-ocultar-barra");
    await alcanzarAccesibilidad(pg);
    paso(
      `[${vista[0]}x${vista[1]}] Menu hidden: Tab reaches the show button; Enter opens the menu and Settings > Accessibility is then reachable`
    );
    await ir(pg, "pos/nueva");
    await pg.evaluate(() => {
      LP.permisos.puede = (a: string) => a !== "ver:config";
      LP.a11y.sincronizarAccesoBarra();
    });
    assert.ok(
      (await pg.locator("#a11y-abrir").isVisible()) &&
        (await pg.evaluate(() => document.getElementById("barra")!.contains(document.getElementById("a11y-abrir"))))
    );
    await tabHasta(pg, "#a11y-abrir");
    await pg.keyboard.press("Enter");
    await pg.waitForSelector(".a11y-panel");
    paso(
      `[${vista[0]}x${vista[1]}] A profile without Settings: the Accessibility button sits in the menu, Tab reaches it and Enter opens the panel`
    );
    await ctx.close();
  }

  {
    const { ctx, pg } = await abrir(nav, url, [375, 812]);
    await ir(pg, "pos/nueva");
    await tabHasta(pg, "#btn-mas-menu");
    await pg.keyboard.press("Enter");
    await pg.waitForTimeout(350);
    assert.ok(
      (await menuVisible(pg)) &&
        (await pg.evaluate(() => document.getElementById("barra")!.contains(document.activeElement)))
    );
    await alcanzarAccesibilidad(pg);
    paso(
      "Narrow: Tab reaches More, Enter opens the drawer, Settings and then Accessibility are reachable and the panel opens"
    );
    await ir(pg, "pos/nueva");
    await pg.evaluate(() => {
      LP.permisos.puede = (a: string) => a !== "ver:config";
      LP.a11y.sincronizarAccesoBarra();
    });
    await tabHasta(pg, "#btn-mas-menu");
    await pg.keyboard.press("Enter");
    await pg.waitForTimeout(350);
    assert.ok(await pg.locator("#a11y-abrir").isVisible());
    await tabSiguienteHasta(pg, "#a11y-abrir");
    await pg.keyboard.press("Enter");
    await pg.waitForSelector(".a11y-panel");
    paso(
      "Narrow, profile without Settings: the Accessibility button is inside the drawer, reachable by Tab, and opens the panel"
    );
    await ctx.close();
  }

  // ------------------------------------------------------------ 3) tap modes
  {
    const { ctx, pg } = await abrir(nav, url);
    await ir(pg, "pos/nueva");
    const fila = pg.locator("#pos-resultados .renglon-var").first();
    await fila.click();
    await pg.waitForSelector("#sv-agregar");
    assert.equal(await pg.locator("#pos-lineas .lt-fila").count(), 0, "the quantity chooser comes first");
    await pg.locator('.modal .teclado button[data-k="4"]').click();
    await pg.click("#sv-agregar");
    await pg.waitForSelector("#pos-lineas .lt-fila");
    assert.equal((await borrador(pg))["lineas"][0]["cajas"], 4);
    paso("New mode (default): a tap opens the quantity chooser; the line is added with the chosen quantity (4)");
    await tradicional(pg);
    await ir(pg, "pos/nueva");
    await pg.waitForTimeout(300);
    if (await pg.locator(".modal").count()) {
      await pg.locator(".modal .modal-pie button").last().click();
      await pg.waitForTimeout(300); // "keep the draft" question
    }
    await pg.evaluate(() => {
      LP.ui.ir("pos");
    });
    await ir(pg, "pos");
    const nombreAntes = (await borrador(pg))["lineas"].length;
    await pg.locator("#pos-resultados .renglon-var").nth(2).click();
    await pg.waitForTimeout(200);
    assert.equal(await pg.locator(".modal #sv-agregar").count(), 0, "traditional method: no chooser");
    assert.ok(
      (await borrador(pg))["lineas"].length === nombreAntes + 1 && (await borrador(pg))["lineas"].at(-1)["cajas"] === 1
    );
    await pg.locator("#pos-resultados .renglon-var").nth(2).click();
    await pg.waitForTimeout(200);
    assert.ok(
      (await borrador(pg))["lineas"].length === nombreAntes + 1 && (await borrador(pg))["lineas"].at(-1)["cajas"] === 2
    );
    assert.equal(await pg.locator("#pos-lineas .lt-nueva").count(), 1);
    paso(
      "Traditional method: a tap adds quantity 1, a second tap adds +1 to the same line; the changed line is highlighted"
    );
    await ctx.close();
  }

  // ------------------------------------------------------------ 4) ticket-line editor
  {
    const { ctx, pg } = await abrir(nav, url);
    await tradicional(pg);
    await ir(pg, "pos/nueva");
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.locator("#pos-resultados .renglon-var").nth(3).click();
    await pg.waitForTimeout(200);
    const l0 = (await borrador(pg))["lineas"][0];
    const linea = pg.locator("#pos-lineas .lt-fila").first();
    const texto = await linea.innerText();
    assert.ok(texto.includes("1") && texto.includes("$" + (l0["precio"] / 100.0).toFixed(2)), texto); // quantity, unit price and total without opening the editor
    await linea.locator(".lt-abrir").click();
    await pg.waitForSelector("#le-guardar");
    await pg.waitForFunction(() => document.activeElement && document.activeElement.id === "le-cajas", undefined, {
      timeout: 2000,
    }); // the quantity gets the focus
    await pg.fill("#le-cajas", "3");
    await pg.fill("#le-precio", "20.00");
    assert.ok((await pg.innerText("#le-sub")) === "$60.00", await pg.innerText("#le-sub"));
    await pg.keyboard.press("Enter");
    await pg.waitForSelector("#le-guardar", { state: "detached" });
    const b0 = (await borrador(pg))["lineas"][0];
    assert.ok(b0["cajas"] === 3 && b0["precio"] === 2000 && b0["manual"] === true);
    await pg.waitForFunction(
      () =>
        document.activeElement &&
        document.activeElement.closest(".lt-fila") &&
        document.activeElement.closest(".lt-fila")!.getAttribute("data-i") === "0",
      undefined,
      { timeout: 2000 }
    ); // the focus goes back to the line
    paso(
      "Line editor: quantity 3 and price $20.00 typed, live total $60.00, Enter confirms, the focus returns to the line"
    );
    await linea.locator(".lt-abrir").click();
    await pg.waitForSelector("#le-guardar");
    await pg.fill("#le-cajas", "9");
    await pg.keyboard.press("Escape");
    await pg.waitForSelector("#le-guardar", { state: "detached" });
    assert.equal((await borrador(pg))["lineas"][0]["cajas"], 3);
    await linea.locator(".lt-abrir").click();
    await pg.waitForSelector("#le-guardar");
    await pg.fill("#le-cajas", "0");
    await pg.click("#le-guardar");
    await pg.waitForTimeout(250);
    assert.ok(
      (await pg.locator("#le-guardar").count()) === 1 && (await borrador(pg))["lineas"][0]["cajas"] === 3,
      "0 is not allowed"
    );
    await pg.click('#le-cajas ~ button, .cant-grande button[data-c="1"]');
    assert.equal(await pg.inputValue("#le-cajas"), "1");
    await pg.locator('.teclado button[data-k="5"]').click();
    assert.equal(await pg.inputValue("#le-cajas"), "15"); // digits append once the quantity was touched
    await pg.locator(".modal-pie button", { hasText: "Cancel" }).click();
    await pg.waitForSelector("#le-guardar", { state: "detached" });
    paso("Escape/Cancel keep the line; 0 is refused; steppers and keypad work");
    const n = (await borrador(pg))["lineas"].length;
    await linea.locator(".lt-abrir").click();
    await pg.waitForSelector("#le-guardar");
    await pg.locator(".modal-pie button", { hasText: "Remove line" }).click();
    await pg.waitForSelector("#le-guardar", { state: "detached" });
    assert.equal((await borrador(pg))["lineas"].length, n - 1);
    await pg.locator(".toast-deshacer").click();
    await pg.waitForTimeout(200);
    assert.equal((await borrador(pg))["lineas"].length, n);
    paso("Remove from the editor (with undo)");
    await ctx.close();
  }
  // without venta:cambiar_precio the price is read-only (and shows the special-price badge when it applies)
  {
    const { ctx, pg } = await abrir(nav, url);
    await tradicional(pg);
    await sinPermisos(pg, "venta:cambiar_precio");
    await ir(pg, "pos/nueva");
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.waitForTimeout(200);
    assert.equal(await pg.locator("#pos-lineas [data-precio-fijo]").count(), 1);
    await pg.locator("#pos-lineas .lt-abrir").first().click();
    await pg.waitForSelector("#le-guardar");
    assert.equal(await pg.locator("#le-precio[readonly]").count(), 1);
    await pg.fill("#le-cajas", "2");
    await pg.keyboard.press("Enter");
    await pg.waitForSelector("#le-guardar", { state: "detached" });
    assert.equal((await borrador(pg))["lineas"][0]["cajas"], 2);
    paso(
      "Without venta:cambiar_precio: the price is read-only in the editor and on the line, the quantity still changes"
    );
    await ctx.close();
  }

  // ------------------------------------------------------------ 5) new customer from the POS
  {
    const { ctx, pg } = await abrir(nav, url);
    await tradicional(pg);
    await ir(pg, "pos/nueva");
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.waitForTimeout(200);
    const antes: number = await pg.evaluate(() => LP.datos.clientes().length);
    await pg.click("#pos-btn-cliente");
    await pg.waitForSelector("#bc-nuevo");
    await pg.click("#bc-nuevo");
    await pg.waitForSelector("#cf-nombre");
    // the first field has the focus as soon as the dialog is there, and a field the person picks keeps it (a late autofocus
    // once moved the cursor back to Name under load, and the phone number ended up in the name)
    assert.equal(await pg.evaluate(() => document.activeElement?.id), "cf-nombre");
    await pg.focus("#cf-telefono");
    await pg.waitForTimeout(150);
    assert.equal(await pg.evaluate(() => document.activeElement?.id), "cf-telefono");
    await pg.fill("#cf-nombre", "Cliente de Prueba POS");
    await pg.fill("#cf-direccion", "1 Test St");
    await pg.fill("#cf-telefono", "(555) 010-0199");
    await pg.locator(".modal-pie button.btn-primario").last().click();
    await pg.waitForSelector("#cf-nombre", { state: "detached" });
    // the draft is saved in the background: wait until it names the new customer instead of a fixed pause (300 ms was not
    // always enough on a slower CI runner)
    await pg.waitForFunction((n) => {
      const d = LP.datos.meta("borradorPOS");
      return !!(d && d.clienteId && LP.datos.cliente(d.clienteId) && LP.datos.cliente(d.clienteId).nombre === n);
    }, "Cliente de Prueba POS");
    const d = await borrador(pg);
    assert.equal(await pg.evaluate(() => LP.datos.clientes().length), antes + 1);
    assert.ok(
      (await pg.evaluate((id) => LP.datos.cliente(id).nombre, d["clienteId"])) === "Cliente de Prueba POS" &&
        d["lineas"].length === 1
    );
    assert.ok((await pg.innerText("#pos-cliente")).includes("Cliente de Prueba POS"));
    paso(
      "New customer from the POS picker: Name has the focus at once and a field picked keeps it; becomes the ticket's customer and the cart (1 line) is untouched"
    );
    await pg.click("#pos-btn-cliente");
    await pg.waitForSelector("#bc-nuevo");
    await pg.click("#bc-nuevo");
    await pg.waitForSelector("#cf-nombre");
    await pg.locator(".modal-pie button", { hasText: "Cancel" }).last().click();
    await pg.waitForTimeout(200);
    if (await pg.locator(".modal").count()) await pg.locator(".modal-x").last().click();
    assert.ok((await borrador(pg))["clienteId"] === d["clienteId"] && (await borrador(pg))["lineas"].length === 1);
    paso("Cancelling the form changes nothing");
    await ctx.close();
  }
  // a double click on "Record payment" records one payment
  {
    const { ctx, pg } = await abrir(nav, url);
    const cli: string = await pg.evaluate(
      () => LP.datos.clientes().find((c: any) => LP.datos.ventasCobrables(c.id).length).id
    );
    const antes: number = await pg.evaluate(() => LP.datos.pagos().length);
    await pg.evaluate((id) => LP.pagosUI.registrar({ clienteId: id }), cli);
    await pg.waitForSelector("#rp-monto");
    await pg.fill("#rp-monto", "1.00");
    await pg.locator(".modal-pie button.btn-primario").last().dblclick();
    await pg.waitForTimeout(400);
    assert.equal(await pg.evaluate(() => LP.datos.pagos().length), antes + 1);
    paso("Record payment: a double click on Save records one payment");
    await ctx.close();
  }
  {
    const { ctx, pg } = await abrir(nav, url);
    await sinPermisos(pg, "clientes:editar");
    await ir(pg, "pos/nueva");
    await pg.click("#pos-btn-cliente");
    await pg.waitForSelector("#bc-q");
    assert.equal(await pg.locator("#bc-nuevo").count(), 0);
    paso("Without clientes:editar the 'New customer' action is not offered");
    await ctx.close();
  }

  // ------------------------------------------------------------ 6) total box with 30 lines; the cart scrolls on its own
  for (const vista of [
    [1194, 834],
    [1024, 768],
  ] as [number, number][]) {
    const { ctx, pg } = await abrir(nav, url, vista);
    await pg.evaluate(() => {
      const vs: any[] = [];
      LP.datos.productos().forEach((p: any) => p.variantes.forEach((v: any) => vs.push([p, v])));
      const d = LP.datos.meta("borradorPOS") || {};
      const b = {
        tipo: "venta",
        clienteId: "CL-0000",
        lineas: [] as any[],
        otrosCargos: 0,
        descuentoModo: "$",
        descuentoValor: 0,
        notas: "",
        entrega: { fecha: "2030-01-07", camionId: null, auto: true },
        pago: { metodo: "Efectivo", recibido: null, referencia: "" },
        editandoId: null,
        deCotizacionId: null,
      };
      for (let i = 0; i < 30; i++) {
        const [p, v] = vs[i % vs.length];
        b.lineas.push({
          productoId: p.id,
          varianteId: v.id,
          descripcion: LP.datos.descripcion(p, v),
          cajas: 1 + (i % 3),
          precio: 1000 + i,
          unidades: v.unidades || null,
          oz: v.oz || null,
          aplicaSodaTax: false,
          sku: v.sku || "",
          especial: false,
          manual: true,
        });
      }
      LP.datos.guardarMeta("borradorPOS", b);
    });
    await ir(pg, "pos");
    assert.equal(await pg.locator("#pos-lineas .lt-fila").count(), 30);
    const cobrar = await caja(pg.locator("#pos-cobrar"));
    assert.ok(cobrar.y >= 0 && cobrar.y + cobrar.height <= vista[1], JSON.stringify(cobrar));
    assert.ok((await pg.locator("#t-total").isVisible()) && (await caja(pg.locator("#t-total"))).y + 20 < vista[1]);
    const sc: number[] = await pg.evaluate(() => {
      const e = document.getElementById("pos-lineas")!;
      return [e.scrollHeight, e.clientHeight, window.scrollY, document.documentElement.scrollHeight, innerHeight];
    });
    assert.ok(sc[0] > sc[1] + 200 && sc[2] === 0 && sc[3] <= sc[4] + 1, JSON.stringify(sc));
    assert.ok(
      (await caja(pg.locator("#pos-lineas"))).height >= 150,
      JSON.stringify(await caja(pg.locator("#pos-lineas")))
    );
    paso(
      `[${vista[0]}x${vista[1]}] 30 lines: the total and the collect button stay in view, the ticket list scrolls on its own (${Math.trunc((await caja(pg.locator("#pos-lineas"))).height)} px tall), the page does not scroll`
    );
    await pg.screenshot({ path: path.join(CAP, `${nombre}-pos-30-lineas-${vista[0]}.png`) });
    await ctx.close();
  }

  // ------------------------------------------------------------ 7) catalogue of 1,000 presentations
  {
    const { ctx, pg } = await abrir(nav, url);
    await pg.evaluate(() => {
      const l: any[] = [];
      for (let i = 0; i < 100; i++) {
        const vs: any[] = [];
        for (let j = 0; j < 10; j++)
          vs.push({
            id: "V-mass-" + i + "-" + j,
            sabor: "S" + j,
            tamano: "T" + j,
            unidades: 6,
            oz: 0,
            sku: "M" + i + "-" + j,
            precio: 500 + j,
            costo: 300,
          });
        l.push({ id: "P-mass-" + i, nombre: "Masivo " + i, categoria: "General", aplicaSodaTax: false, variantes: vs });
      }
      LP.datos.guardarProductos(l);
      LP.lista.invalidar();
    });
    await ir(pg, "pos/nueva");
    assert.ok(
      (await pg.evaluate(() => LP.datos.productos().reduce((s: number, p: any) => s + p.variantes.length, 0))) >= 1000
    );
    const filas = await pg.locator("#pos-resultados .renglon-var").count();
    const nodos: number = await pg.evaluate(
      () => document.getElementById("pos-resultados")!.querySelectorAll("*").length
    );
    assert.ok(0 < filas && filas <= 50 && nodos < 2500, JSON.stringify([filas, nodos]));
    await pg.fill("#pos-q", "M7-3");
    await pg.waitForTimeout(400);
    assert.ok(
      (await pg.locator("#pos-resultados .renglon-var").count()) >= 1 &&
        (await pg.locator("#pos-resultados .renglon-var").first().innerText()).includes("Masivo 7")
    );
    paso(`1,000+ presentations: ${filas} rows and ${nodos} nodes in the list (paged), search narrows it`);
    await ctx.close();
  }

  // ------------------------------------------------------------ 8) narrow screen
  {
    const { ctx, pg } = await abrir(nav, url, [375, 812]);
    await tradicional(pg);
    await ir(pg, "pos/nueva");
    assert.ok((await pg.locator("#pos-barra-movil").isVisible()) && !(await pg.locator("#pos-totales").isVisible()));
    assert.ok(await pg.locator("#btn-mas-menu").isVisible());
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.locator("#pos-resultados .renglon-var").nth(2).click();
    await pg.waitForTimeout(200);
    assert.ok(
      (await pg.innerText("#pbm-cuenta")).includes("2 products") && (await pg.innerText("#pbm-total")).startsWith("$")
    );
    await pg.click("[data-a=ver-carrito]");
    await pg.waitForTimeout(250);
    assert.ok(
      (await pg.locator("#pos-lineas .lt-fila").count()) === 2 &&
        (await pg.locator("#pos-cobrar").isVisible()) &&
        !(await pg.locator("#pos-q").isVisible())
    );
    const c = await caja(pg.locator("#pos-cobrar"));
    assert.ok(c.y + c.height <= 812, JSON.stringify(c));
    assert.ok((await pg.evaluate(() => document.documentElement.scrollWidth)) <= 376);
    await pg.click("[data-a=ver-productos]");
    await pg.waitForTimeout(250);
    assert.ok((await pg.locator("#pos-q").isVisible()) && !(await pg.locator("#pos-lineas").isVisible()));
    paso(
      "375x812: products view with the count + total bar, 'View ticket' shows the lines and the total (collect button in view), 'Products' goes back; no horizontal scroll"
    );
    await ctx.close();
  }

  // ------------------------------------------------------------ 9) payment: starts on credit, collapsible
  {
    const { ctx, pg } = await abrir(nav, url);
    await tradicional(pg);
    await ir(pg, "pos/nueva");
    assert.ok(
      (await pg.getAttribute("#pos-pago-toggle", "aria-expanded")) === "false" &&
        !(await pg.locator("#pos-metodos").isVisible())
    );
    assert.ok(
      (await pg.innerText("#pos-pago-toggle")).includes("Payment: Credit") &&
        (await pg.innerText("#pos-pago-toggle")).includes("Collecting now: $0.00")
    );
    assert.equal((await borrador(pg))["pago"]["metodo"], "Crédito");
    await pg.click("#pos-btn-cliente");
    await pg.waitForSelector("#bc-q");
    await pg.fill("#bc-q", "a");
    await pg.waitForTimeout(250);
    await pg.locator(".modal [data-id]:not([data-id='CL-0000'])").first().click();
    await pg.waitForSelector(".modal", { state: "detached" });
    const cid: string = (await borrador(pg))["clienteId"];
    assert.ok(cid !== "CL-0000");
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.waitForTimeout(200);
    const total: number = await pg.evaluate(() => LP.datos.calcularVenta(LP.datos.meta("borradorPOS")).total);
    assert.ok((await pg.innerText("#pos-cobrar")).includes("SAVE ON CREDIT"));
    const saldo0: number = await pg.evaluate((c) => LP.datos.saldoCliente(c), cid);
    await pg.click("#pos-pago-toggle");
    assert.ok(
      (await pg.locator("#pos-metodos").isVisible()) &&
        (await pg.getAttribute("#pos-pago-toggle", "aria-expanded")) === "true"
    );
    assert.ok((await pg.locator('#pos-metodos [data-m="Crédito"]').getAttribute("aria-pressed")) === "true");
    await pg.click("#pos-pago-toggle");
    assert.ok(!(await pg.locator("#pos-metodos").isVisible()));
    paso(
      "New ticket: payment is collapsed and says 'Payment: Credit · Collecting now: $0.00'; expanding shows the methods"
    );
    let antes = await idsVentas(pg);
    const pagos0: number = await pg.evaluate(() => LP.datos.pagos().length);
    await pg.dblclick("#pos-cobrar"); // a double tap saves one sale
    await pg.waitForSelector(".modal #vp-papel");
    await pg.waitForTimeout(300);
    assert.equal((await idsVentas(pg)).length, antes.length + 1, "a double tap saves one sale");
    const v = await ventaNueva(pg, antes);
    v["pagos"] = (await pg.evaluate(() => LP.datos.pagos().length)) - pagos0;
    assert.ok(
      v["pagado"] === 0 && v["pagos"] === 0 && v["total"] === total && v["estado"] === "Pendiente",
      JSON.stringify(v)
    );
    assert.equal(await pg.evaluate((c) => LP.datos.saldoCliente(c), cid), saldo0 + total);
    const recibo = await pg.innerText(".modal #vp-papel");
    assert.ok(
      recibo.includes("$" + (total / 100.0).toFixed(2)) && !recibo.split("Balance")[0].slice(-40).includes("Paid"),
      recibo.slice(0, 600)
    );
    paso(
      "Collecting on the default (double tap): one sale saved unpaid (no payment), the customer's balance grows by the total; the receipt shows the balance"
    );
    // the browser's Back button after saving neither saves again nor brings the sold ticket back
    const tras = (await idsVentas(pg)).length;
    await pg.goBack();
    await pg.waitForTimeout(300);
    if (!/#\/pos/.test(await pg.evaluate(() => location.hash))) await pg.goForward();
    await pg.waitForTimeout(300);
    assert.equal((await idsVentas(pg)).length, tras, "Back saves nothing");
    assert.equal(((await borrador(pg)) || { lineas: [] })["lineas"].length, 0, "the sold ticket does not come back");
    paso("Back after saving: no second sale and the sold ticket does not come back");
    await ctx.close();
  }
  // cash by hand: the summary says cash and the amount; a draft keeps its method after a reload
  {
    const { ctx, pg } = await abrir(nav, url);
    await tradicional(pg);
    await ir(pg, "pos/nueva");
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.waitForTimeout(200);
    await elegirMetodo(pg, "Efectivo");
    const total: number = await pg.evaluate(() => LP.datos.calcularVenta(LP.datos.meta("borradorPOS")).total);
    await pg.click("#pos-pago-toggle"); // collapse again: the summary still says it
    assert.ok(
      (await pg.innerText("#pos-pago-toggle")).includes("Payment: Cash") &&
        (await pg.innerText("#pos-pago-toggle")).includes(`Collecting now: $${(total / 100.0).toFixed(2)}`)
    );
    assert.ok((await borrador(pg))["pago"]["metodo"] === "Efectivo" && !("auto" in (await borrador(pg))["pago"]));
    await pg.waitForTimeout(300);
    await ir(pg, "ventas", null);
    await ir(pg, "pos");
    assert.ok(
      (await borrador(pg))["pago"]["metodo"] === "Efectivo" &&
        (await pg.innerText("#pos-pago-toggle")).includes("Payment: Cash")
    );
    paso(
      "Cash chosen by hand: the collapsed summary says 'Payment: Cash' and the amount collected now; the draft keeps it after leaving and coming back"
    );
    await ctx.close();
  }
  // a stored draft from before this change (cash, no 'auto' mark) is not touched
  {
    const { ctx, pg } = await abrir(nav, url);
    await pg.evaluate(() => {
      const b = {
        tipo: "venta",
        clienteId: "CL-0000",
        lineas: [],
        otrosCargos: 0,
        descuentoModo: "$",
        descuentoValor: 0,
        notas: "",
        entrega: { fecha: "2030-01-07", camionId: null, auto: true },
        pago: { metodo: "Efectivo", recibido: null, referencia: "" },
        editandoId: null,
        deCotizacionId: null,
      };
      LP.datos.guardarMeta("borradorPOS", b);
    });
    await ir(pg, "pos");
    assert.ok((await pg.innerText("#pos-pago-toggle")).includes("Payment: Cash"));
    paso("A draft stored before the change keeps its cash method");
    await ctx.close();
  }
  // cash-only customer, quotes, edited sale, module off
  {
    const { ctx, pg } = await abrir(nav, url);
    await tradicional(pg);
    await pg.evaluate(() => {
      const c = LP.datos.clientes().filter((c: any) => c.id !== "CL-0000")[0];
      c.formaPago = "Solo efectivo";
      LP.datos.guardarCliente(c);
      (window as any).__solo = c.id;
    });
    const solo: string = await pg.evaluate(() => (window as any).__solo);
    await ir(pg, "pos/nueva?cliente=" + solo);
    assert.ok(
      (await pg.innerText("#pos-pago-toggle")).includes("Payment: Cash") &&
        (await borrador(pg))["pago"]["metodo"] === "Efectivo"
    );
    await pg.click("#pos-btn-cliente");
    await pg.waitForSelector("#bc-q");
    await pg.locator(".modal [data-id='CL-0000']").click();
    await pg.waitForSelector(".modal", { state: "detached" });
    assert.ok(
      (await pg.innerText("#pos-pago-toggle")).includes("Payment: Credit"),
      "the untouched default follows the customer"
    );
    paso("A cash-only customer starts on cash; changing to another customer (payment untouched) goes back to credit");
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.waitForTimeout(200);
    await pg.click("[data-tipo=cotizacion]");
    await pg.waitForTimeout(200);
    assert.ok(
      (await pg.innerText("#pos-cobrar")).toUpperCase().includes("SAVE QUOTE") ||
        (await pg.innerText("#pos-cobrar")).toUpperCase().includes("QUOTE")
    );
    let antes = await idsVentas(pg);
    const pagos0: number = await pg.evaluate(() => LP.datos.pagos().length);
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal");
    const cot = await ventaNueva(pg, antes);
    assert.ok(
      cot && cot["tipo"] === "cotizacion" && (await pg.evaluate(() => LP.datos.pagos().length)) === pagos0,
      JSON.stringify(cot)
    );
    paso("A quote ignores payment");
    await pg.keyboard.press("Escape");
    // an edited sale keeps being a credit sale (it has no payments)
    await ir(pg, "pos/nueva");
    await pg.locator("#pos-resultados .renglon-var").nth(1).click();
    await pg.waitForTimeout(200);
    antes = await idsVentas(pg);
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal #vp-papel");
    await pg.keyboard.press("Escape");
    const vid: string = (await ventaNueva(pg, antes))["id"];
    await ir(pg, "pos/editar/" + vid);
    assert.ok(
      (await pg.innerText("#pos-pago-toggle")).includes("Payment: Credit") &&
        (await borrador(pg))["pago"]["metodo"] === "Crédito"
    );
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal #vp-papel");
    await pg.keyboard.press("Escape");
    assert.equal(await pg.evaluate(() => LP.datos.pagos().length), pagos0);
    paso("Editing an existing (unpaid) sale keeps it a credit sale: saving it creates no payment");
    await pg.evaluate(() => {
      const c = LP.datos.config();
      c.personalizacion = LP.pers.fusionar(c.personalizacion, { modulos: { cobros: false } });
      LP.datos.guardarConfig(c);
      LP.pers.refrescar();
    });
    await ir(pg, "pos/nueva");
    assert.ok(
      (await pg.innerText("#pos-pago-toggle")).includes("Payment: Cash") &&
        (await pg.locator('#pos-metodos [data-m="Crédito"]').count()) === 0
    );
    paso("With the Collections module off there is no credit: the ticket starts on cash");
    await ctx.close();
  }

  // ------------------------------------------------------------ 10) Personalize → Views: the tap-mode option
  {
    const { ctx, pg } = await abrir(nav, url);
    await pg.evaluate(() => {
      location.hash = "#/config";
    });
    await pg.waitForTimeout(400);
    await pg.evaluate(() => {
      LP.ui.ir("config/personalizar");
    });
    await pg.waitForTimeout(600);
    if ((await pg.locator("#pz-guardar").count()) === 0) {
      await pg.evaluate(() => {
        LP.ui.ir("config/personalizar");
      });
      await pg.waitForTimeout(600);
    }
    await pg.locator("#pz-guardar").waitFor();
    await pg.locator("[data-ap='vistas'], button:has-text('Views')").first().click();
    await pg.waitForTimeout(300);
    assert.ok(
      (await pg.locator("#pz-pos-toque-nuevo").isChecked()) &&
        !(await pg.locator("#pz-pos-toque-tradicional").isChecked())
    );
    const txt = await pg.innerText(".pers-toque");
    assert.ok(
      txt.includes("New mode") &&
        txt.includes("Traditional method") &&
        txt.includes("quantity chooser") &&
        txt.includes("straight away"),
      txt
    );
    await pg.locator("#pz-pos-toque-tradicional").check();
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(500);
    assert.ok(
      (await pg.evaluate(() => LP.datos.config().modoToquePos)) === "tradicional" &&
        (await pg.evaluate(() => LP.pers.modoToque())) === "tradicional"
    );
    paso("Personalize → Views: 'New mode' is the default; choosing 'Traditional method' and saving stores it");
    await ctx.close();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const destinos = args.length ? args : ["index"];
  CAP = path.join(RAIZ, "pruebas", "capturas");
  fs.mkdirSync(CAP, { recursive: true });
  const nav = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  for (const d of destinos) {
    const url = "file://" + (d === "dist" ? path.join(RAIZ, "dist", "index.html") : rutaIndex());
    console.log(`== e2e_pos (${d})`);
    await correr(d, url, nav);
  }
  await nav.close();
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 console errors");
  console.log(`\nOK e2e_pos: ${pasos} pasos`);
}

if (import.meta.main) {
  await main();
}
