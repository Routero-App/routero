/*
  pruebas/e2e_guia.mts — Getting started card on Home and the spotlight tours (Playwright + Google Chrome). Local mode, sample data.
  Usage: node pruebas/e2e_guia.mts [index]
  Covers:
   - Home shows the Getting started card with "N of M done"; the count matches LP.guia.pasos; a step button navigates
   - "Hide" dismisses the card and it stays hidden after a route change; Settings → About brings it back
   - the tour starts on the first visit to #/pos, #/catalogo and #/entregas; the card is a dialog, focus is inside it
   - Next / Back / Done move through the stops; Done marks the screen as seen (no tour on the second visit); Esc skips and marks it seen
   - the header "Tour" button replays it; with reduced motion the tour still works
   - nothing is stored on the device (localStorage stays empty)
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { rutaIndex } from "./ayuda_pagina.mts";

declare const LP: any; // page global of the app

const INIT =
  "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;";
const errores: string[] = [];
let pasos = 0;
function paso(t: string): void {
  pasos += 1;
  console.log(`  ${String(pasos).padStart(2)}. ${t}`);
}

async function abrir(nav: Browser, vista: [number, number], reducido = false): Promise<Page> {
  const ctx = await nav.newContext({
    viewport: { width: vista[0], height: vista[1] },
    reducedMotion: reducido ? "reduce" : "no-preference",
  });
  await ctx.addInitScript(INIT);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(`console ${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errores.push(`pageerror: ${e}`));
  await pg.goto("file://" + rutaIndex());
  await pg.waitForSelector("body.listo");
  return pg;
}
async function ir(pg: Page, ruta: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, ruta);
  await pg.waitForTimeout(250);
}

async function tarjetaInicio(pg: Page): Promise<void> {
  await ir(pg, "inicio");
  // make sure at least one step is open: this test company has no printing preference saved
  await pg.waitForSelector("#guia-inicio");
  const txt = (await pg.textContent("#guia-inicio-progreso"))!;
  const esperado = await pg.evaluate(() => {
    const d = LP.datos;
    const lista = LP.guia.pasos({
      productos: d.productos(),
      clientes: d.clientes(),
      ventas: d.ventas(),
      impresora: LP.impresionSistema.preferencias(d.config()).guardado,
      aplica: { producto: true, cliente: true, venta: true, impresora: true, equipo: false },
    });
    const r = LP.guia.resumen(lista);
    return `${r.hechos} of ${r.total} done`;
  });
  assert.equal(txt, esperado);
  paso(`Home card says "${txt}" (matches LP.guia.pasos)`);

  const pasosDom = await pg.locator("#guia-inicio .guia-paso").count();
  assert.ok(pasosDom >= 3);
  assert.equal(
    await pg.locator("#guia-inicio .guia-paso[data-paso=equipo]").count(),
    0,
    "no team step without sign-in"
  );
  paso("no 'Invite your team' step in local mode");

  await pg.locator("#guia-inicio [data-paso=venta] button").click();
  await pg.waitForFunction(() => location.hash === "#/pos");
  paso("a step button navigates (Make your first sale → #/pos)");

  await ir(pg, "inicio");
  await pg.click("#guia-ocultar");
  await pg.waitForTimeout(150);
  assert.equal(await pg.locator("#guia-inicio").count(), 0);
  await ir(pg, "clientes");
  await ir(pg, "inicio");
  assert.equal(await pg.locator("#guia-inicio").count(), 0);
  paso("Hide dismisses the card and it stays hidden after a route change");

  await ir(pg, "config/acerca");
  await pg.click("#guia-mostrar");
  await ir(pg, "inicio");
  assert.equal(await pg.locator("#guia-inicio").count(), 1);
  paso("Settings → About 'Show getting started again' brings it back");
}

async function recorrido(pg: Page, ruta: string, sel: string): Promise<void> {
  await ir(pg, ruta);
  await pg.waitForSelector("#guia-capa .guia-tarjeta");
  const cuenta = pg.locator(".guia-contador");
  const total = Number(((await cuenta.textContent()) || "").split("/")[1]);
  assert.ok(total >= 1);
  assert.equal(await pg.getAttribute(".guia-tarjeta", "role"), "dialog");
  assert.equal(await pg.getAttribute(".guia-tarjeta", "aria-modal"), "true");
  assert.ok(
    await pg.evaluate(() => document.querySelector(".guia-tarjeta")!.contains(document.activeElement)),
    "focus inside card"
  );
  assert.ok(await pg.locator(sel).first().isVisible());
  paso(`#/${ruta}: tour starts on first visit (1 / ${total}), card is a dialog with the focus inside`);

  if (total > 1) {
    await pg.click("[data-guia=siguiente]");
    assert.equal((await cuenta.textContent())!.trim(), `2 / ${total}`);
    await pg.click("[data-guia=atras]");
    assert.equal((await cuenta.textContent())!.trim(), `1 / ${total}`);
    await pg.keyboard.press("ArrowRight");
    assert.equal((await cuenta.textContent())!.trim(), `2 / ${total}`);
    await pg.keyboard.press("ArrowLeft");
    assert.equal((await cuenta.textContent())!.trim(), `1 / ${total}`);
    paso("Next / Back and the arrow keys move between stops");
    for (let i = 1; i < total; i++) await pg.click("[data-guia=siguiente]");
  }
  assert.equal((await pg.textContent("[data-guia=siguiente]"))!.trim(), "Done");
  await pg.click("[data-guia=siguiente]");
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  assert.equal(await pg.evaluate((r) => (LP.prefs.leer("guia_vista") || {})[r.split("/")[0]], ruta), true);
  await ir(pg, "inicio");
  await ir(pg, ruta);
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  paso(`Done marks #/${ruta} as seen: no tour on the second visit`);

  await pg.click("#guia-tour");
  await pg.waitForSelector("#guia-capa");
  paso("the header 'Tour' button replays it");
  await pg.keyboard.press("Escape");
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  paso("Esc closes the tour");
}

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const vista of [
    [1024, 768],
    [390, 844],
  ] as [number, number][]) {
    console.log(`== e2e_guia ${vista.join("x")}`);
    const pg = await abrir(nav, vista);
    await tarjetaInicio(pg);
    await recorrido(pg, "pos", "#pos-q");
    await recorrido(pg, "catalogo", "#k-q");
    await recorrido(pg, "entregas", "#en-fecha");
    assert.equal(await pg.evaluate(() => localStorage.length), 0);
    paso("nothing stored in localStorage");
    await pg.context().close();
  }

  console.log("== e2e_guia reduced motion + Esc marks seen");
  const pg = await abrir(nav, [1024, 768], true);
  await ir(pg, "pos");
  await pg.waitForSelector("#guia-capa");
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".guia-tarjeta")!).animationName),
    "none"
  );
  await pg.keyboard.press("ArrowRight");
  await pg.keyboard.press("Escape");
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  await ir(pg, "inicio");
  await ir(pg, "pos");
  assert.equal(await pg.locator("#guia-capa").count(), 0);
  paso("reduced motion: no animation, tour works, Esc skips and marks it seen");

  await nav.close();
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 console errors");
  console.log(`\nOK e2e_guia: ${pasos} steps`);
}

if (import.meta.main) {
  await main();
}
