/*
  tests/e2e_motion.mts — Motion: dialogs fade/scale in and out, confirms are compact, reduced motion switches it all off
  (Playwright + Chromium). Sample data only.
  Usage: node tests/e2e_motion.mts
  Covers:
   - a dialog leaves the DOM after its exit transition, modalStack/con-modal update at once, Escape and the backdrop still close it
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

async function open(nav: Browser, reduced: boolean): Promise<Page> {
  const ctx = await nav.newContext({
    viewport: { width: 1024, height: 768 },
    reducedMotion: reduced ? "reduce" : "no-preference",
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

/** Number of dialog layers in the DOM. */
function layers(pg: Page): Promise<number> {
  return pg.evaluate(() => document.querySelectorAll(".modal-capa").length);
}

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const pg = await open(nav, false);

  // 1) a plain dialog: header, transition, removal after close
  await pg.evaluate(() => {
    LP.ui.modal({ titulo: "Plain", html: "<p>Body</p>", botones: [{ texto: "OK" }] });
  });
  await pg.waitForSelector(".modal-capa .modal-cab");
  assert.equal(await pg.locator(".modal-compacto").count(), 0, "a plain dialog is not compact");
  const exit = await pg.evaluate(() => {
    const seconds = (e: Element) => parseFloat(getComputedStyle(e).transitionDuration);
    const layer = document.querySelector(".modal-capa")!;
    const dialog = layer.querySelector(".modal")!;
    const arrives = [seconds(layer), seconds(dialog)];
    layer.classList.add("cerrando");
    const leaves = [seconds(layer), seconds(dialog)];
    layer.classList.remove("cerrando");
    return { arrives, leaves };
  });
  assert.deepEqual(exit, { arrives: [0.18, 0.18], leaves: [0.12, 0.12] }, "a dialog leaves quicker than it arrives");
  assert.ok(await pg.evaluate(() => document.body.classList.contains("con-modal")));
  await pg.keyboard.press("Escape");
  assert.ok(await pg.evaluate(() => !document.body.classList.contains("con-modal")), "con-modal drops at once");
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  step("A dialog closes with Escape: con-modal drops at once and .modal-capa leaves the DOM after the exit");

  // backdrop click closes too
  await pg.evaluate(() => {
    LP.ui.modal({ titulo: "Backdrop", html: "<p>Body</p>" });
  });
  await pg.waitForSelector(".modal-capa");
  await pg.mouse.click(5, 5);
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  step("A click on the backdrop closes it and removes it");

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
  step("A confirm uses .modal-compacto: no header bar, the title is an h2 in the body, role=dialog labelled by it");
  const response = pg.evaluate(() => new Promise((ok) => (window as any).LP.ui.confirmar("Second", {}).then(ok)));
  await pg.waitForFunction(() => document.querySelectorAll(".modal-capa").length === 2);
  await pg.keyboard.press("Escape");
  assert.equal(await response, false, "Escape answers false");
  await pg.keyboard.press("Escape");
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  step("Escape answers a confirm with false and both layers are removed");

  // 3) danger confirm
  await pg.evaluate(() => {
    void LP.ui.confirmar("Delete it?", { peligro: true, textoSi: "Delete" });
  });
  await pg.waitForSelector(".modal-compacto .icono-peligro svg");
  assert.equal(await pg.locator(".modal-compacto .btn-peligro").count(), 1);
  await pg.locator(".modal-compacto .btn-peligro").click();
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  step("A danger confirm shows the red icon and its button closes and removes the dialog");

  // 4) a screen change: the new container starts as .entrando and loses it
  await pg.evaluate(() => {
    location.hash = "#/clientes";
  });
  await pg.waitForSelector("#contenido:not(.entrando)");
  step("A screen change ends with #contenido without .entrando");
  assert.ok(
    (await pg.evaluate(() => getComputedStyle(document.getElementById("contenido")!).transitionDuration)) !== "0s"
  );
  step("#contenido has a transition (not reduced)");
  const fades = await pg.evaluate(() =>
    ["btn-icono", "btn-ayuda", "cliente-sel", "tarjeta-producto", "web-enlace"].map((name) => {
      const e = document.createElement("button");
      e.className = name;
      document.body.append(e);
      const c = getComputedStyle(e);
      const r = `${c.transitionProperty.includes("border-color")} ${c.transitionDuration.split(",")[0]}`;
      e.remove();
      return r;
    })
  );
  assert.deepEqual(new Set(fades), new Set(["true 0.12s"]), "every control fades its hover with the same token");
  step("Hover fades with --dur-1 in icon buttons, help, customers, products and links");

  // 5) pill glide on a segmented control that re-renders the screen (Dashboard period)
  await pg.evaluate(() => {
    location.hash = "#/inicio";
  });
  await pg.waitForSelector(".dash-periodo button.activo");
  await pg.waitForSelector("#contenido:not(.entrando)");
  await pg.waitForTimeout(250); // the screen's own entry (--dur-1) has settled
  const period = await pg.locator(".dash-periodo button:not(.activo)").first().getAttribute("data-periodo");
  await pg.locator(`.dash-periodo button[data-periodo="${period}"]`).click();
  const trip = await pg.evaluate(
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
  assert.ok(trip.pildora, "a .pildora travels while the period changes");
  assert.match(trip.clip, /^inset\(/, "the pill moves by clip-path");
  assert.equal(trip.activoFondo, "rgba(0, 0, 0, 0)", "the new option hides its own background while the pill travels");
  await pg.waitForFunction(
    () => !document.querySelector(".pildora") && !document.querySelector(".pildora-viaja, .pildora-llega")
  );
  assert.notEqual(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".dash-periodo button.activo")!).backgroundColor),
    "rgba(0, 0, 0, 0)",
    "after the glide the active option paints itself again"
  );
  assert.equal(await pg.locator(`.dash-periodo button[data-periodo="${period}"]`).getAttribute("aria-pressed"), "true");
  step("Dashboard period: a pill glides (clip-path) to the new option, then leaves and the option paints itself");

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
  step("With the keyboard (Enter) the pill glides the same way");

  // a segmented control that only moves the class (Reports views)
  await pg.evaluate(() => {
    location.hash = "#/reportes";
  });
  await pg.waitForSelector(".rep-vistas button.activo");
  await pg.waitForSelector("#contenido:not(.entrando)");
  await pg.waitForTimeout(250);
  const view = await pg.locator(".rep-vistas button:not(.activo)").first().getAttribute("data-vista");
  const target = pg.locator(`.rep-vistas button[data-vista="${view}"]`);
  await target.click();
  assert.ok(
    await pg.evaluate(
      () => new Promise((ok) => requestAnimationFrame(() => ok(!!document.querySelector(".rep-vistas .pildora"))))
    ),
    "the Reports views glide"
  );
  await pg.waitForFunction(() => !document.querySelector(".pildora"));
  assert.equal(await target.getAttribute("aria-pressed"), "true");
  step("Reports views (class-only change) glide too and keep aria-pressed");

  // interrupted: a second option chosen mid-glide takes over from where the pill is, and everything ends clean
  const others = await pg
    .locator(".rep-vistas button:not(.activo)")
    .evaluateAll((bs) => bs.map((b) => b.getAttribute("data-vista")));
  await pg.locator(`.rep-vistas button[data-vista="${others[0]}"]`).click();
  await pg.waitForTimeout(90);
  await pg.locator(`.rep-vistas button[data-vista="${others[1]}"]`).click();
  await pg.waitForFunction(() => !document.querySelector(".pildora, .pildora-viaja, .pildora-llega"));
  assert.equal(await pg.locator(".rep-vistas button.activo").getAttribute("data-vista"), others[1]);
  assert.equal(await pg.locator(".rep-vistas button.activo").count(), 1);
  step("A second choice mid-glide takes over and leaves no pill behind");

  // 6) the help popover grows from its trigger
  await pg.evaluate(() => {
    location.hash = "#/clientes";
  });
  await pg.waitForSelector("#guia-ayuda-seccion");
  await pg.locator("#guia-ayuda-seccion").click();
  await pg.waitForSelector("#guia-popover");
  const origin = await pg.evaluate(() => {
    const a = document.getElementById("guia-ayuda-seccion")!.getBoundingClientRect();
    const p = document.getElementById("guia-popover")!;
    const left = parseFloat(p.style.left), // its own box (the bounding rect is scaled while it grows)
      up = parseFloat(p.style.top);
    const [x, y] = getComputedStyle(p).transformOrigin.split(" ").map(parseFloat);
    return { x, y, esperadoX: a.left + a.width / 2 - left, debajo: up >= a.bottom - 1, alto: p.offsetHeight };
  });
  assert.ok(Math.abs(origin.x - origin.esperadoX) <= 2, `origin x ${origin.x} on the trigger (${origin.esperadoX})`);
  assert.equal(origin.y, origin.debajo ? 0 : Math.round(origin.alto), "origin on the edge that faces the trigger");
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.getElementById("guia-popover")!).animationName),
    "ayuda-crece"
  );
  await pg.keyboard.press("Escape");
  await pg.waitForSelector("#guia-popover", { state: "detached" });
  step('The help popover grows from its "?" (transform-origin on the trigger) and Escape closes it');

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
  step(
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
  assert.equal(await layers(pg), 1, "an action answering false keeps the dialog open");
  await pg.keyboard.press("Escape");
  await pg.waitForSelector(".modal-capa", { state: "detached" });
  step(
    "An action answering false clears aria-busy, enables the button again with the focus on it and keeps the dialog open"
  );

  // 8) reduced motion: transitions off, removal at once
  const pr = await open(nav, true);
  await pr.evaluate(() => {
    void LP.ui.confirmar("Sure?", {});
  });
  await pr.waitForSelector(".modal-compacto");
  const dur = await pr.evaluate(() => {
    const sec = (s: string) =>
      Math.max(...s.split(",").map((x) => parseFloat(x) * (x.trim().endsWith("ms") ? 0.001 : 1)));
    return [".modal-capa", ".modal", "#contenido"].map((q) =>
      sec(getComputedStyle(document.querySelector(q)!).transitionDuration)
    );
  });
  for (const d of dur) assert.ok(d <= 0.001, `transition-duration ${d}s should be <= 1ms`);
  step("With prefers-reduced-motion the computed transition-duration is <= 1 ms");
  await pr.keyboard.press("Escape");
  assert.equal(await layers(pr), 0, "the dialog is removed at once under reduced motion");
  step("Under reduced motion the dialog is removed immediately");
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
  const periodR = await pr.locator(".dash-periodo button:not(.activo)").first().getAttribute("data-periodo");
  await pr.locator(`.dash-periodo button[data-periodo="${periodR}"]`).click();
  await pr.waitForTimeout(350);
  assert.equal(await pr.evaluate(() => (window as any).__vioPildora), false, "no pill under reduced motion");
  assert.equal(
    await pr.locator(`.dash-periodo button[data-periodo="${periodR}"]`).getAttribute("aria-pressed"),
    "true"
  );
  step("Under reduced motion the option changes at once, with no pill");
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
  step("Under reduced motion the busy bar is static");

  await nav.close();
  assert.ok(!errors.length, `Console errors: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 console errors");
  console.log(`\nOK e2e_movimiento: ${steps} steps`);
}

if (import.meta.main) {
  await main();
}
