/*
  pruebas/e2e_movimiento.mts — Motion: dialogs fade/scale in and out, confirms are compact, reduced motion switches it all off
  (Playwright + Chromium). Sample data only.
  Usage: node pruebas/e2e_movimiento.mts
  Covers:
   - a dialog leaves the DOM after its exit transition, pilaModales/con-modal update at once, Escape and the backdrop still close it
   - a confirm uses .modal-compacto (no header bar, title h2 in the body); a danger confirm has the red icon; the plain dialog keeps its header
   - a new screen starts with .entrando and loses it within a few frames
   - with prefers-reduced-motion the transition durations are <= 1 ms and the dialog is removed at once
   - pill glide: changing a segmented control (re-rendered: Dashboard period; class-only: Reports views) draws a .pildora that
     travels by clip-path and leaves; the active option gets its own background back; keyboard (Enter) glides too; a second
     choice mid-glide takes over
   - the help popover grows from its "?": transform-origin sits on the trigger's centre, on the edge that faces it
   - a dialog action that returns a promise marks its button aria-busy (indeterminate bar) until it settles
   - reduced motion: no pill and a static busy bar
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

async function abrir(nav: Browser, reducido: boolean): Promise<Page> {
  const ctx = await nav.newContext({
    viewport: { width: 1024, height: 768 },
    reducedMotion: reducido ? "reduce" : "no-preference",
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

/** Number of dialog layers in the DOM. */
function capas(pg: Page): Promise<number> {
  return pg.evaluate(() => document.querySelectorAll(".modal-capa").length);
}

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const pg = await abrir(nav, false);

  // 1) a plain dialog: header, transition, removal after close
  await pg.evaluate(() => {
    LP.ui.modal({ titulo: "Plain", html: "<p>Body</p>", botones: [{ texto: "OK" }] });
  });
  await pg.waitForSelector(".modal-capa .modal-cab");
  assert.equal(await pg.locator(".modal-compacto").count(), 0, "a plain dialog is not compact");
  assert.ok(await pg.evaluate(() => document.body.classList.contains("con-modal")));
  await pg.keyboard.press("Escape");
  assert.ok(await pg.evaluate(() => !document.body.classList.contains("con-modal")), "con-modal drops at once");
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  paso("A dialog closes with Escape: con-modal drops at once and .modal-capa leaves the DOM after the exit");

  // backdrop click closes too
  await pg.evaluate(() => {
    LP.ui.modal({ titulo: "Backdrop", html: "<p>Body</p>" });
  });
  await pg.waitForSelector(".modal-capa");
  await pg.mouse.click(5, 5);
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  paso("A click on the backdrop closes it and removes it");

  // 2) a confirm is compact: no header, h2 inside the body, buttons in one row
  await pg.evaluate(() => {
    void LP.ui.confirmar("Sure?", { titulo: "Confirm it" });
  });
  await pg.waitForSelector(".modal-capa .modal.modal-compacto");
  assert.equal(await pg.locator(".modal-compacto .modal-cab").count(), 0, "no header bar");
  assert.equal(await pg.locator(".modal-compacto .modal-cuerpo h2").innerText(), "Confirm it");
  assert.equal(await pg.locator(".modal-compacto .icono-peligro").count(), 0, "no danger icon on a plain confirm");
  assert.equal(await pg.getAttribute(".modal-compacto", "role"), "dialog");
  assert.equal(
    await pg.getAttribute(".modal-compacto", "aria-labelledby"),
    await pg.locator(".modal-compacto h2").getAttribute("id")
  );
  paso("A confirm uses .modal-compacto: no header bar, the title is an h2 in the body, role=dialog labelled by it");
  const respuesta = pg.evaluate(() => new Promise((ok) => (window as any).LP.ui.confirmar("Second", {}).then(ok)));
  await pg.waitForFunction(() => document.querySelectorAll(".modal-capa").length === 2);
  await pg.keyboard.press("Escape");
  assert.equal(await respuesta, false, "Escape answers false");
  await pg.keyboard.press("Escape");
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  paso("Escape answers a confirm with false and both layers are removed");

  // 3) danger confirm
  await pg.evaluate(() => {
    void LP.ui.confirmar("Delete it?", { peligro: true, textoSi: "Delete" });
  });
  await pg.waitForSelector(".modal-compacto .icono-peligro svg");
  assert.equal(await pg.locator(".modal-compacto .btn-peligro").count(), 1);
  await pg.locator(".modal-compacto .btn-peligro").click();
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  paso("A danger confirm shows the red icon and its button closes and removes the dialog");

  // 4) a screen change: the new container starts as .entrando and loses it
  await pg.evaluate(() => {
    location.hash = "#/clientes";
  });
  await pg.waitForSelector("#contenido:not(.entrando)");
  paso("A screen change ends with #contenido without .entrando");
  assert.ok(
    (await pg.evaluate(() => getComputedStyle(document.getElementById("contenido")!).transitionDuration)) !== "0s"
  );
  paso("#contenido has a transition (not reduced)");

  // 5) pill glide on a segmented control that re-renders the screen (Dashboard period)
  await pg.evaluate(() => {
    location.hash = "#/inicio";
  });
  await pg.waitForSelector(".dash-periodo button.activo");
  await pg.waitForSelector("#contenido:not(.entrando)");
  await pg.waitForTimeout(250); // the screen's own entry (160 ms) has settled
  const periodo = await pg.locator(".dash-periodo button:not(.activo)").first().getAttribute("data-periodo");
  await pg.locator(`.dash-periodo button[data-periodo="${periodo}"]`).click();
  const viaje = await pg.evaluate(
    () =>
      new Promise<{ pildora: boolean; clip: string; activoFondo: string }>((ok) =>
        requestAnimationFrame(() => {
          const g = document.querySelector(".dash-periodo")!;
          const p = g.querySelector(".pildora") as HTMLElement | null;
          ok({
            pildora: !!p && g.classList.contains("pildora-viaja"),
            clip: p ? getComputedStyle(p).clipPath : "",
            activoFondo: getComputedStyle(g.querySelector("button.activo")!).backgroundColor,
          });
        })
      )
  );
  assert.ok(viaje.pildora, "a .pildora travels while the period changes");
  assert.match(viaje.clip, /^inset\(/, "the pill moves by clip-path");
  assert.equal(viaje.activoFondo, "rgba(0, 0, 0, 0)", "the new option hides its own background while the pill travels");
  await pg.waitForFunction(
    () => !document.querySelector(".pildora") && !document.querySelector(".pildora-viaja, .pildora-llega")
  );
  assert.notEqual(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".dash-periodo button.activo")!).backgroundColor),
    "rgba(0, 0, 0, 0)",
    "after the glide the active option paints itself again"
  );
  assert.equal(
    await pg.locator(`.dash-periodo button[data-periodo="${periodo}"]`).getAttribute("aria-pressed"),
    "true"
  );
  paso("Dashboard period: a pill glides (clip-path) to the new option, then leaves and the option paints itself");

  // keyboard: Enter on another option glides too
  await pg.locator(".dash-periodo button:not(.activo)").first().focus();
  await pg.keyboard.press("Enter");
  assert.ok(
    await pg.evaluate(
      () => new Promise((ok) => requestAnimationFrame(() => ok(!!document.querySelector(".dash-periodo .pildora"))))
    ),
    "Enter glides too"
  );
  await pg.waitForFunction(() => !document.querySelector(".pildora"));
  paso("With the keyboard (Enter) the pill glides the same way");

  // a segmented control that only moves the class (Reports views)
  await pg.evaluate(() => {
    location.hash = "#/reportes";
  });
  await pg.waitForSelector(".rep-vistas button.activo");
  await pg.waitForSelector("#contenido:not(.entrando)");
  await pg.waitForTimeout(250);
  const vista = await pg.locator(".rep-vistas button:not(.activo)").first().getAttribute("data-vista");
  const destino = pg.locator(`.rep-vistas button[data-vista="${vista}"]`);
  await destino.click();
  assert.ok(
    await pg.evaluate(
      () => new Promise((ok) => requestAnimationFrame(() => ok(!!document.querySelector(".rep-vistas .pildora"))))
    ),
    "the Reports views glide"
  );
  await pg.waitForFunction(() => !document.querySelector(".pildora"));
  assert.equal(await destino.getAttribute("aria-pressed"), "true");
  paso("Reports views (class-only change) glide too and keep aria-pressed");

  // interrupted: a second option chosen mid-glide takes over from where the pill is, and everything ends clean
  const otras = await pg
    .locator(".rep-vistas button:not(.activo)")
    .evaluateAll((bs) => bs.map((b) => b.getAttribute("data-vista")));
  await pg.locator(`.rep-vistas button[data-vista="${otras[0]}"]`).click();
  await pg.waitForTimeout(90);
  await pg.locator(`.rep-vistas button[data-vista="${otras[1]}"]`).click();
  await pg.waitForFunction(() => !document.querySelector(".pildora, .pildora-viaja, .pildora-llega"));
  assert.equal(await pg.locator(".rep-vistas button.activo").getAttribute("data-vista"), otras[1]);
  assert.equal(await pg.locator(".rep-vistas button.activo").count(), 1);
  paso("A second choice mid-glide takes over and leaves no pill behind");

  // 6) the help popover grows from its trigger
  await pg.evaluate(() => {
    location.hash = "#/clientes";
  });
  await pg.waitForSelector("#guia-ayuda-seccion");
  await pg.locator("#guia-ayuda-seccion").click();
  await pg.waitForSelector("#guia-popover");
  const origen = await pg.evaluate(() => {
    const a = document.getElementById("guia-ayuda-seccion")!.getBoundingClientRect();
    const p = document.getElementById("guia-popover")!;
    const izq = parseFloat(p.style.left), // its own box (the bounding rect is scaled while it grows)
      arriba = parseFloat(p.style.top);
    const [x, y] = getComputedStyle(p).transformOrigin.split(" ").map(parseFloat);
    return { x, y, esperadoX: a.left + a.width / 2 - izq, debajo: arriba >= a.bottom - 1, alto: p.offsetHeight };
  });
  assert.ok(Math.abs(origen.x - origen.esperadoX) <= 2, `origin x ${origen.x} on the trigger (${origen.esperadoX})`);
  assert.equal(origen.y, origen.debajo ? 0 : Math.round(origen.alto), "origin on the edge that faces the trigger");
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.getElementById("guia-popover")!).animationName),
    "ayuda-crece"
  );
  await pg.keyboard.press("Escape");
  await pg.waitForSelector("#guia-popover", { state: "detached" });
  paso('The help popover grows from its "?" (transform-origin on the trigger) and Escape closes it');

  // 7) busy button: a dialog action that returns a promise
  await pg.evaluate(() => {
    (window as any).__soltar = null;
    (window as any).__veces = 0;
    LP.ui.modal({
      titulo: "Save",
      html: "<p>Body</p>",
      botones: [
        { texto: "Cancel" },
        {
          texto: "Save",
          clase: "btn-primario",
          id: "b-ocupado",
          accion: () => {
            (window as any).__veces++;
            return new Promise((ok) => ((window as any).__soltar = ok));
          },
        },
      ],
    });
  });
  await pg.locator("#b-ocupado").click();
  assert.equal(await pg.getAttribute("#b-ocupado", "aria-busy"), "true", "busy while the promise runs");
  // a second tap while it runs (double click, impatient finger, slow network) does not run the action again
  assert.ok(await pg.locator("#b-ocupado").isDisabled(), "disabled while its action runs");
  await pg.evaluate(() => document.getElementById("b-ocupado")!.click());
  await pg.keyboard.press("Enter");
  assert.equal(await pg.evaluate(() => (window as any).__veces), 1, "the action ran once");
  assert.match(
    await pg.evaluate(() => getComputedStyle(document.getElementById("b-ocupado")!, "::after").animationName),
    /btn-ocupado-barre/
  );
  await pg.evaluate(() => (window as any).__soltar(true));
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  paso(
    "A dialog action that returns a promise shows aria-busy (indeterminate bar), is disabled so a second tap does not run it again, and the dialog closes when it resolves"
  );
  await pg.evaluate(() => {
    LP.ui.modal({
      titulo: "Fails",
      html: "<p>Body</p>",
      botones: [{ texto: "Try", id: "b-falla", accion: () => Promise.resolve(false) }],
    });
  });
  await pg.locator("#b-falla").click();
  await pg.waitForFunction(() => !document.getElementById("b-falla")!.hasAttribute("aria-busy"));
  assert.ok(await pg.locator("#b-falla").isEnabled(), "usable again once its action answers");
  assert.equal(await pg.evaluate(() => document.activeElement?.id), "b-falla", "the focus is back on the button");
  assert.equal(await capas(pg), 1, "an action answering false keeps the dialog open");
  await pg.keyboard.press("Escape");
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  paso(
    "An action answering false clears aria-busy, enables the button again with the focus on it and keeps the dialog open"
  );

  // 8) reduced motion: transitions off, removal at once
  const pr = await abrir(nav, true);
  await pr.evaluate(() => {
    void LP.ui.confirmar("Sure?", {});
  });
  await pr.waitForSelector(".modal-compacto");
  const dur = await pr.evaluate(() => {
    const seg = (s: string) =>
      Math.max(...s.split(",").map((x) => parseFloat(x) * (x.trim().endsWith("ms") ? 0.001 : 1)));
    return [".modal-capa", ".modal", "#contenido"].map((q) =>
      seg(getComputedStyle(document.querySelector(q)!).transitionDuration)
    );
  });
  for (const d of dur) assert.ok(d <= 0.001, `transition-duration ${d}s should be <= 1ms`);
  paso("With prefers-reduced-motion the computed transition-duration is <= 1 ms");
  await pr.keyboard.press("Escape");
  assert.equal(await capas(pr), 0, "the dialog is removed at once under reduced motion");
  paso("Under reduced motion the dialog is removed immediately");
  await pr.evaluate(() => {
    location.hash = "#/inicio";
  });
  await pr.waitForSelector(".dash-periodo button.activo");
  await pr.evaluate(() => {
    (window as any).__vioPildora = false;
    new MutationObserver(() => {
      if (document.querySelector(".pildora")) (window as any).__vioPildora = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const periodoR = await pr.locator(".dash-periodo button:not(.activo)").first().getAttribute("data-periodo");
  await pr.locator(`.dash-periodo button[data-periodo="${periodoR}"]`).click();
  await pr.waitForTimeout(350);
  assert.equal(await pr.evaluate(() => (window as any).__vioPildora), false, "no pill under reduced motion");
  assert.equal(
    await pr.locator(`.dash-periodo button[data-periodo="${periodoR}"]`).getAttribute("aria-pressed"),
    "true"
  );
  paso("Under reduced motion the option changes at once, with no pill");
  await pr.evaluate(() => {
    LP.ui.modal({
      titulo: "Save",
      html: "<p>Body</p>",
      botones: [{ texto: "Save", id: "b-r", accion: () => new Promise(() => {}) }],
    });
  });
  await pr.locator("#b-r").click();
  assert.equal(
    await pr.evaluate(() => getComputedStyle(document.getElementById("b-r")!, "::after").animationName),
    "none",
    "the busy bar is static under reduced motion"
  );
  paso("Under reduced motion the busy bar is static");

  await nav.close();
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 console errors");
  console.log(`\nOK e2e_movimiento: ${pasos} steps`);
}

if (import.meta.main) {
  await main();
}
