/*
  pruebas/e2e_iframe.mts — the app (dist/index.html) inside an <iframe sandbox="allow-scripts
  allow-same-origin allow-modals allow-popups allow-downloads">, built with DOM calls in montarIframe()
  (no HTML file: the parent is a plain-text file of pruebas/ shown by Chrome, so the app keeps a file:// parent of the same origin).
  Checks: it starts · it saves data (or warns clearly) · Print does not break and offers the browser ·
  exporting a backup works · 0 console errors.   Usage: node pruebas/e2e_iframe.mts
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Frame, type Page } from "playwright";
import { expect } from "@playwright/test";
import { IDIOMA_ES } from "./idioma_es.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the pilot's real catalog as fixture (privado/la-popular/)

declare const LP: any; // page global of the app

const RAIZ = path.resolve(import.meta.dirname, "..");

// Simulates the app embedded in another page (a site preview, etc.): a full-page iframe with the sandbox flags below.
const MONTAR_IFRAME = () => {
  document.title = "Prueba: la app dentro de un iframe";
  document.documentElement.lang = "es";
  document.head.replaceChildren();
  document.body.replaceChildren();
  for (const el of [document.documentElement, document.body]) Object.assign(el.style, { margin: "0", height: "100%" });
  const fr = document.createElement("iframe");
  fr.id = "app";
  fr.setAttribute("sandbox", "allow-scripts allow-same-origin allow-modals allow-popups allow-downloads");
  Object.assign(fr.style, { border: "0", width: "100%", height: "100%", display: "block" });
  fr.src = "../../dist/index.html";
  document.body.append(fr);
};

async function montarIframe(pg: Page): Promise<void> {
  // Any plain file of pruebas/ works as the parent; Chrome shows it as text with no scripts of its own. The iframe's
  // relative src (../../dist/index.html) resolves from pruebas/vendor/ to app/dist/index.html, the page the old iframe.html loaded.
  await pg.goto("file://" + path.join(RAIZ, "pruebas", "vendor", "axe-LICENSE.txt"));
  await pg.evaluate(MONTAR_IFRAME);
}

const marco = (pg: Page): Frame => pg.frames().filter((x) => x.url().includes("dist/index.html"))[0];

async function main(): Promise<void> {
  const errores: string[] = [];
  let ok: boolean;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 }, acceptDownloads: true });
    await ctx.addInitScript(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;");
    await rutasFotos(ctx);
    const pg = await ctx.newPage();
    pg.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") errores.push(m.text());
    });
    pg.on("pageerror", (e) => errores.push(e.message));
    await montarIframe(pg);
    const fr = pg.frameLocator("#app");
    pg.frame({ url: (u) => u.href.endsWith("dist/index.html") || u.href.includes("dist/index.html") });
    await fr.locator("body.listo").waitFor({ timeout: 15000 });
    let f = marco(pg);
    const motor = await f.evaluate(() => LP.datos.motor());
    console.log("  1. Arranca dentro del iframe · motor de datos:", motor);
    if (motor === "memoria") {
      await expect(fr.locator(".modal")).toContainText("No se pueden guardar");
      console.log("  2. No puede guardar y lo AVISA en pantalla");
      await fr.locator(".modal-pie button").first().click();
    } else {
      await f.evaluate(() => {
        location.hash = "#/clientes/nuevo";
      });
      await fr.locator("#cf-nombre").fill("Cliente Iframe");
      await fr.locator("#cf-telefono").fill("2155550111");
      await fr.locator("#cf-guardar").click();
      await f.waitForFunction(
        () => LP.datos.estado() === "guardado" && LP.datos.clientes().some((c: any) => c.nombre === "Cliente Iframe")
      );
      await montarIframe(pg); // reload: same parent page, iframe built again
      await fr.locator("body.listo").waitFor({ timeout: 15000 });
      f = marco(pg);
      assert.ok(
        await f.evaluate(() => LP.datos.clientes().some((c: any) => c.nombre === "Cliente Iframe")),
        "no persistió en el iframe"
      );
      console.log("  2. Guarda datos y siguen al recargar");
    }
    // Printing with PassPRNT inside the iframe: it does not break and offers the browser
    await f.evaluate(() => {
      location.hash = "#/config/impresora";
    });
    await fr.locator("#sec-impresora button[data-a=prueba]").click();
    await fr.locator(".modal-pie button", { hasText: "Imprimir" }).click();
    await expect(fr.locator(".modal").last()).toContainText("navegador", { timeout: 8000 });
    assert.equal(
      await fr.locator(".modal").last().locator("button", { hasText: "Imprimir desde el navegador" }).count(),
      1
    );
    await f.evaluate(() => {
      const w = window as any;
      w.__imp = 0;
      new MutationObserver(() => {
        const x = document.getElementById("lp-recibo-iframe") as any;
        if (x && !x.__p) {
          x.__p = 1;
          x.contentWindow.print = () => w.__imp++;
        }
      }).observe(document.body, { childList: true });
    });
    await fr.locator(".modal").last().locator("button", { hasText: "Imprimir desde el navegador" }).click();
    await f.waitForFunction(() => (window as any).__imp > 0, undefined, { timeout: 5000 });
    console.log("  3. Imprimir (PassPRNT) no rompe: ofrece y usa 'Imprimir desde el navegador'");
    await fr.locator(".modal .modal-x").last().click();
    // Export backup
    await f.evaluate(() => {
      location.hash = "#/config/respaldo";
    });
    const [d] = await Promise.all([
      pg.waitForEvent("download"),
      fr.locator("#sec-respaldo button[data-a=exportar]").click(),
    ]);
    assert.ok(d.suggestedFilename().startsWith("la-popular-respaldo-"));
    console.log("  4. Exportar respaldo descarga", d.suggestedFilename());
    ok = !errores.length;
    console.log("  5. Errores de consola:", errores.length, errores.slice(0, 3));
  } finally {
    await nav.close();
  }
  console.log(ok ? "\nTODO EN VERDE" : "\nCON FALLAS");
  process.exit(ok ? 0 : 1);
}

if (import.meta.main) {
  await main();
}
