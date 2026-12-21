/*
  pruebas/e2e_guia.mts — Getting started card, contextual "?" help popovers, opt-in tours,
  Accessibility tour launcher, and full-route pop-up/overflow audit (Playwright + Google Chrome).
  Usage: node pruebas/e2e_guia.mts [index]
  Covers:
   - Home shows the Getting started card with "N of M done"; Hide dismisses it; Settings → About restores it
   - No cluttered "#guia-tour" text button in the header
   - First visit to screens with tours shows a non-blocking opt-in banner (#guia-invitacion), NOT an abrupt spotlight
   - Dismissing the opt-in banner ("Not now") marks the screen as seen in LP.prefs("guia_vista")
   - Starting the tour moves through stops with Next / Back / Arrow keys / Done / Esc cleanly
   - Contextual "?" help button (#guia-ayuda-seccion) works on hover (desktop) and tap (mobile), stays in viewport,
     and launches the guided tour from inside the popover; panel "?" buttons work too
   - Accessibility panel offers "Start tour of this screen" ([data-a11y-tour])
   - Full-route audit across 10 core screens verifies: "?" help present, 0 blocking "Got it" pop-ups,
     0 console errors, and 0 horizontal overflow on iPad (1024x768) and modern mobile (390x844)
   - Nothing is stored in localStorage
*/
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { rutaIndex } from "./ayuda_pagina.mts";

declare const LP: any; // page global of the app

const INIT =
  "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;";
const errors: string[] = [];
let steps = 0;
function step(t: string): void {
  steps += 1;
  console.log(`  ${String(steps).padStart(2)}. ${t}`);
}

async function open(nav: Browser, view: [number, number], reduced = false): Promise<Page> {
  const ctx = await nav.newContext({
    viewport: { width: view[0], height: view[1] },
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  await ctx.addInitScript(INIT);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`console ${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
  await pg.goto("file://" + rutaIndex());
  await pg.waitForSelector("body.listo");
  return pg;
}
async function go(pg: Page, route: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, route);
  await pg.waitForTimeout(260);
}

async function homeCard(pg: Page): Promise<void> {
  await go(pg, "inicio");
  await pg.waitForSelector("#guia-inicio");
  // First visit on Home offers opt-in invitation (not abrupt spotlight takeover)
  assert.equal(await pg.locator("#guia-capa").count(), 0, "no abrupt spotlight on first visit");
  await pg.waitForSelector("#guia-invitacion");
  await pg.click("[data-guia-inv=omitir]");
  await pg.waitForTimeout(120);
  assert.equal(await pg.locator("#guia-invitacion").count(), 0);
  assert.equal(await pg.evaluate(() => (LP.prefs.leer("guia_vista") || {}).inicio), true);
  step("Home shows opt-in invitation banner; 'Not now' dismisses it and saves guia_vista.inicio");

  const txt = (await pg.textContent("#guia-inicio-progreso"))!;
  const expected = await pg.evaluate(() => {
    const d = LP.datos;
    const list = LP.guia.pasos({
      productos: d.productos(),
      clientes: d.clientes(),
      ventas: d.ventas(),
      impresora: LP.impresionSistema.preferencias(d.config()).guardado,
      equipo: false,
      aplica: { producto: true, cliente: true, venta: true, impresora: true, equipo: false },
    });
    const r = LP.guia.resumen(list);
    return `${r.hechos} of ${r.total} done`;
  });
  assert.equal(txt, expected);
  step(`Home card says "${txt}" (matches LP.guia.pasos)`);

  const domSteps = await pg.locator("#guia-inicio .guia-paso").count();
  assert.ok(domSteps >= 3);
  assert.equal(
    await pg.locator("#guia-inicio .guia-paso[data-paso=equipo]").count(),
    0,
    "no team step without sign-in"
  );
  step("no 'Invite your team' step in local mode");

  // Panel "?" contextual help inside Dashboard
  const btnPanel = pg.locator('[data-ayuda-panel="dashGrafica"]').first();
  await btnPanel.click();
  await pg.waitForSelector("#guia-popover");
  const popRect = await pg.evaluate(() => {
    const r = document.getElementById("guia-popover")!.getBoundingClientRect();
    return { left: r.left, right: r.right, vw: window.innerWidth };
  });
  assert.ok(popRect.left >= 0 && popRect.right <= popRect.vw + 1, "panel help popover fits in viewport");
  await pg.keyboard.press("Escape");
  assert.equal(await pg.locator("#guia-popover").count(), 0);
  step("Dashboard panel '?' help opens floating popover inside viewport and closes with Esc");

  await pg.locator("#guia-inicio [data-paso=venta] button").click();
  await pg.waitForFunction(() => location.hash === "#/pos");
  step("a step button navigates (Make your first sale → #/pos)");

  await go(pg, "inicio");
  await pg.click("#guia-ocultar");
  await pg.waitForTimeout(150);
  assert.equal(await pg.locator("#guia-inicio").count(), 0);
  await go(pg, "clientes");
  await go(pg, "inicio");
  assert.equal(await pg.locator("#guia-inicio").count(), 0);
  step("Hide dismisses the card and it stays hidden after a route change");

  await go(pg, "config/acerca");
  await pg.click("#guia-mostrar");
  await go(pg, "inicio");
  assert.equal(await pg.locator("#guia-inicio").count(), 1);
  step("Settings → About 'Show getting started again' brings it back");
}

async function walkthrough(pg: Page, route: string, sel: string, isDesktop: boolean): Promise<void> {
  await go(pg, route);
  // Ensure old cluttered "Tour" header button is gone
  assert.equal(await pg.locator("#guia-tour").count(), 0, "no #guia-tour button in header");
  // Ensure opt-in banner shows instead of forced modal takeover
  assert.equal(await pg.locator("#guia-capa").count(), 0, "no forced tour takeover on first visit");
  await pg.waitForSelector("#guia-invitacion");
  await pg.click("[data-guia-inv=iniciar]");
  await pg.waitForSelector("#guia-capa .guia-tarjeta");

  const account = pg.locator(".guia-contador");
  const total = Number(((await account.textContent()) || "").split("/")[1]);
  assert.ok(total >= 1);
  assert.equal(await pg.getAttribute(".guia-tarjeta", "role"), "dialog");
  assert.equal(await pg.getAttribute(".guia-tarjeta", "aria-modal"), "true");
  assert.ok(
    await pg.evaluate(() => document.querySelector(".guia-tarjeta")!.contains(document.activeElement)),
    "focus inside card"
  );
  assert.ok(await pg.locator(sel).first().isVisible());
  step(`#/${route}: opt-in banner launches tour (1 / ${total}), dialog has focus`);

  if (total > 1) {
    await pg.click("[data-guia=siguiente]");
    assert.equal((await account.textContent())!.trim(), `2 / ${total}`);
    await pg.click("[data-guia=atras]");
    assert.equal((await account.textContent())!.trim(), `1 / ${total}`);
    await pg.keyboard.press("ArrowRight");
    assert.equal((await account.textContent())!.trim(), `2 / ${total}`);
    await pg.keyboard.press("ArrowLeft");
    assert.equal((await account.textContent())!.trim(), `1 / ${total}`);
    step("Next / Back and arrow keys move between stops");
    for (let i = 1; i < total; i++) await pg.click("[data-guia=siguiente]");
  }
  assert.equal((await pg.textContent("[data-guia=siguiente]"))!.trim(), "Done");
  await pg.click("[data-guia=siguiente]");
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  assert.equal(await pg.locator("#capa-modales .modal").count(), 0, "zero error pop-ups after finishing tour");
  assert.equal(await pg.evaluate((r) => (LP.prefs.leer("guia_vista") || {})[r.split("/")[0]], route), true);
  await go(pg, "inicio");
  await go(pg, route);
  assert.equal(await pg.locator("#guia-invitacion").count(), 0);
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  step(`Done marks #/${route} as seen: no banner or tour on revisit, 0 error pop-ups`);

  // Contextual "?" help button next to the section title
  const helpBtn = pg.locator("#guia-ayuda-seccion");
  await helpBtn.waitFor({ state: "visible" });
  if (isDesktop) {
    await helpBtn.hover();
    await pg.waitForSelector("#guia-popover");
    step(`#/${route}: hovering '?' opens floating help popover`);
  }
  await helpBtn.click();
  await pg.waitForSelector("#guia-popover #guia-iniciar-tour");
  const popBox = await pg.evaluate(() => {
    const r = document.getElementById("guia-popover")!.getBoundingClientRect();
    return { left: r.left, right: r.right, vw: window.innerWidth };
  });
  assert.ok(popBox.left >= 0 && popBox.right <= popBox.vw + 1, "section help popover fits in viewport");
  await pg.click("#guia-iniciar-tour");
  await pg.waitForSelector("#guia-capa");
  step(`#/${route}: '?' popover replays guided tour cleanly`);
  await pg.keyboard.press("Escape");
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  step("Esc closes the tour");
}

async function auditRoutesAndAccessibility(pg: Page): Promise<void> {
  // Accessibility panel has guided tour trigger
  await go(pg, "config/accesibilidad");
  await pg.waitForSelector("[data-a11y-tour]");
  await pg.click("[data-a11y-tour]");
  await pg.waitForSelector("#guia-capa");
  await pg.keyboard.press("Escape");
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  step("Accessibility panel launches guided tour for current screen");

  // Full-route sweep: verify "?" help, no unexpected blocking modal, no horizontal overflow
  const routes = [
    "inicio",
    "pos",
    "ventas",
    "clientes",
    "catalogo",
    "inventario",
    "entregas",
    "pagos",
    "reportes",
    "config",
  ];
  for (const r of routes) {
    await go(pg, r);
    const info = await pg.evaluate(() => ({
      tieneAyuda: !!document.getElementById("guia-ayuda-seccion"),
      tieneTourViejo: !!document.getElementById("guia-tour"),
      modales: document.querySelectorAll("#capa-modales .modal").length,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    assert.equal(info.tieneAyuda, true, `#/${r} must show contextual '?' help button`);
    assert.equal(info.tieneTourViejo, false, `#/${r} must not render old #guia-tour button`);
    assert.equal(info.modales, 0, `#/${r} must not open unexpected blocking modal`);
    assert.ok(info.overflow <= 2, `#/${r} horizontal overflow (${info.overflow}px)`);
  }
  step(`Full-route audit passed (${routes.length} screens): '?' help active, 0 blocking pop-ups, 0 overflow`);
}

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const view of [
    [1024, 768],
    [390, 844],
  ] as [number, number][]) {
    console.log(`== e2e_guia ${view.join("x")}`);
    const pg = await open(nav, view);
    await homeCard(pg);
    await walkthrough(pg, "pos", "#pos-q", view[0] >= 1024);
    await walkthrough(pg, "catalogo", "#k-q", view[0] >= 1024);
    await walkthrough(pg, "entregas", "#en-fecha", view[0] >= 1024);
    await auditRoutesAndAccessibility(pg);
    assert.equal(await pg.evaluate(() => localStorage.length), 0);
    step("nothing stored in localStorage");
    await pg.context().close();
  }

  console.log("== e2e_guia reduced motion + simulated signed-in preference persistence");
  const pg = await open(nav, [1024, 768], true);
  // Simulate signed-in Supabase RPC with the exact SQL regex constraint ^[A-Za-z0-9_-]{1,60}$
  await pg.evaluate(async () => {
    const regex = /^[A-Za-z0-9_-]{1,60}$/;
    const store: Record<string, any> = {};
    const fakeSb = {
      rpc: async (fn: string, args: any) => {
        if (fn === "routero_mis_preferencias") return { data: { ...store } };
        if (fn === "routero_guardar_preferencia") {
          if (!args || !regex.test(String(args.p_clave || ""))) {
            return { error: { code: "22023", message: "clave de preferencia invalida" } };
          }
          store[args.p_clave] = args.p_valor;
          return { data: { ...store } };
        }
        return { data: {} };
      },
    };
    await LP.prefs.cargar(fakeSb, "u-e2e-guia");
  });
  await go(pg, "pos");
  await pg.waitForSelector("#guia-invitacion");
  await pg.click("[data-guia-inv=iniciar]");
  await pg.waitForSelector("#guia-capa");
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".guia-tarjeta")!).animationName),
    "none"
  );
  await pg.keyboard.press("ArrowRight");
  await pg.keyboard.press("Escape");
  await pg.waitForTimeout(150);
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  assert.equal(await pg.locator("#capa-modales .modal").count(), 0, "no preference error modal");
  assert.equal(await pg.locator("#toasts .toast.peligro").count(), 0, "no preference error toast");
  await go(pg, "inicio");
  await go(pg, "pos");
  assert.equal(await pg.locator("#guia-invitacion").count(), 0);
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  step("reduced motion + signed-in preference save: 0 error pop-ups, Esc skips and persists guia_vista");

  await nav.close();
  assert.ok(!errors.length, `Console errors: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 console errors");
  console.log(`\nOK e2e_guia: ${steps} steps`);
}

if (import.meta.main) {
  await main();
}
