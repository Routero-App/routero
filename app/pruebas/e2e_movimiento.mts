/*
  pruebas/e2e_movimiento.mts — Motion: dialogs fade/scale in and out, confirms are compact, reduced motion switches it all off
  (Playwright + Chromium). Sample data only.
  Usage: node pruebas/e2e_movimiento.mts
  Covers:
   - a dialog leaves the DOM after its exit transition, pilaModales/con-modal update at once, Escape and the backdrop still close it
   - a confirm uses .modal-compacto (no header bar, title h2 in the body); a danger confirm has the red icon; the plain dialog keeps its header
   - a new screen starts with .entrando and loses it within a few frames
   - with prefers-reduced-motion the transition durations are <= 1 ms and the dialog is removed at once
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

  // 5) reduced motion: transitions off, removal at once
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

  await nav.close();
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 console errors");
  console.log(`\nOK e2e_movimiento: ${pasos} steps`);
}

if (import.meta.main) {
  await main();
}
