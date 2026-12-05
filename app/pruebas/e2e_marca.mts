/*
  pruebas/e2e_marca.mts — Part B: per-company customization (Playwright + Chrome).
  Usage: node pruebas/e2e_marca.mts [index|dist]
  1) New, empty installation: full wizard (company, colors, logo; empty catalog; zones/trucks/salespeople) → add 1 product → sell →
     the logo appears on the receipt.
  2) Colors and logo changed from Settings, visible in the sidebar (and a contrast warning).
  3) An installation with La Popular's data starts identical: same color, same name, no wizard.
*/
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import { elegirMetodo } from "./pos_ayuda.mts";
import { IDIOMA_ES } from "./idioma_es.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the pilot's real catalog as fixture (privado/la-popular/)

declare const LP: any; // page global of the app

const RAIZ = path.resolve(import.meta.dirname, "..");
const CAP = path.join(RAIZ, "pruebas", "capturas");
fs.mkdirSync(CAP, { recursive: true });

function png(ruta: string, w = 300, h = 100, color: number[] = [200, 30, 30]): void {
  const fila = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => color).flat())]);
  const datos = zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => fila)));
  const trozo = (t: string, d: Buffer): Buffer => {
    const tipo = Buffer.from(t, "latin1");
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([tipo, d])));
    return Buffer.concat([largo, tipo, d, crc]);
  };
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(w, 0);
  cabecera.writeUInt32BE(h, 4);
  cabecera.set([8, 2, 0, 0, 0], 8);
  fs.writeFileSync(
    ruta,
    Buffer.concat([
      Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
      trozo("IHDR", cabecera),
      trozo("IDAT", datos),
      trozo("IEND", Buffer.alloc(0)),
    ])
  );
}

async function nuevo(
  nav: Browser,
  conAsistente: boolean,
  errores: string[]
): Promise<{ ctx: BrowserContext; pg: Page }> {
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      IDIOMA_ES +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_GUIA = true;" +
      (conAsistente ? "" : " window.LP_SIN_ASISTENTE = true;")
  );
  await rutasFotos(ctx);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(m.text());
  });
  pg.on("pageerror", (e) => errores.push(e.message));
  return { ctx, pg };
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const errores: string[] = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logo-"));
  const logo = path.join(tmp, "logo.png");
  png(logo);

  const paso = (t: string): void => {
    n++;
    console.log("  " + String(n).padStart(2) + ". " + t);
  };

  // ---------- 1) new installation: wizard ----------
  let { ctx, pg } = await nuevo(nav, true, errores);
  const ir = async (r: string): Promise<void> => {
    await pg.evaluate((r) => {
      location.hash = "#/" + r;
    }, r);
    await pg.waitForTimeout(200);
  };
  const modal = () => pg.locator(".modal").last();
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#as-tipo-generica");
  await pg.click("#as-tipo-generica");
  await pg.click("#as-sig");
  await pg.waitForSelector("#as-nombre");
  assert.equal(await pg.evaluate(() => LP.datos.productos().length), 0);
  const texto = await pg.locator("body").innerText();
  assert.ok(!texto.includes("Popular") && !texto.includes("Philadelphia"), "no debe verse la marca de La Popular");
  paso("Instalación vacía: se abre el asistente y no aparece nada de La Popular");
  await pg.screenshot({ path: path.join(CAP, `${nombre}-marca-asistente-1.png`) });

  await pg.fill("#as-nombre", "Distribuidora Sol");
  await pg.fill("#as-tel", "555 010 2030");
  await pg.fill("#as-ciudad", "Miami");
  await pg.fill("#as-estado", "FL");
  await pg.fill("#as-c1", "#0B3D2E");
  await pg.fill("#as-c2", "#C2410C");
  await pg.locator("#as-logo").setInputFiles(logo);
  await pg.waitForSelector("#as-logo-vista img");
  // live preview in the sidebar (behind the wizard)
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
    "rgb(11, 61, 46)"
  );
  assert.equal(await pg.evaluate(() => document.querySelector(".marca-nombre")!.textContent), "DISTRIBUIDORA SOL");
  paso("Paso 1: nombre, colores y logo con vista previa en vivo");
  // contrast: a light color warns and proposes one that does comply
  await pg.fill("#as-c1", "#FFEE00");
  await expect(pg.locator("#as-avisos")).toContainText("casi no se lee");
  await pg.locator("#as-avisos [data-sug=principal]").click();
  const sug = await pg.inputValue("#as-c1");
  assert.ok(await pg.evaluate((c) => LP.marca.contraste(c, "#FFFFFF") >= 4.5, sug), sug);
  await pg.fill("#as-c1", "#0B3D2E");
  paso(`Aviso de contraste AA con sugerencia (${sug}) y vuelta al color elegido`);
  await pg.click("#as-sig");

  await pg.waitForSelector("[data-modulo]");
  await pg.click("#as-sig");
  await pg.waitForSelector("#as-op-vacio");
  await pg.screenshot({ path: path.join(CAP, `${nombre}-marca-asistente-2.png`) });
  await pg.click("#as-op-vacio");
  await pg.click("#as-sig");
  await pg.waitForSelector(".modal", { state: "detached" });
  const c = await pg.evaluate(() => LP.datos.config());
  assert.ok(
    c.empresa.nombre === "Distribuidora Sol" && c.marca.colorPrincipal === "#0B3D2E" && c.marca.ciudad === "Miami"
  );
  assert.ok(
    JSON.stringify(c.vendedores) === "[]" && JSON.stringify(c.zonas) === "[]" && JSON.stringify(c.camiones) === "[]"
  );
  assert.ok(c.marca.logo.startsWith("data:image/") && c.marca.logoEnRecibo === true);
  assert.equal(await pg.evaluate(() => LP.datos.asistentePendiente()), false);
  assert.equal(await pg.evaluate(() => document.title), "Distribuidora Sol · Ventas");
  paso("Cuatro pasos: marca, módulos y catálogo vacío; no se crean vendedores, zonas ni camiones");
  await pg.screenshot({ path: path.join(CAP, `${nombre}-marca-inicio.png`) });

  // it does not come back while moving around the app (local mode keeps nothing across a reload: see e2e_plantillas for the
  // Routero mode, where the server remembers the company was set up)
  await pg.waitForTimeout(600);
  await ir("ventas");
  await ir("inicio");
  await pg.waitForTimeout(400);
  assert.ok(
    (await pg.locator("#as-nombre").count()) === 0 &&
      (await pg.evaluate(() => LP.datos.config().empresa.nombre)) === "Distribuidora Sol"
  );
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
    "rgb(11, 61, 46)"
  );
  paso("Al cambiar de pantalla: sin asistente y con la marca aplicada");

  // empty catalog → add 1 product → sell
  await ir("catalogo");
  await expect(pg.locator("#li-res")).toContainText("Tu catálogo está vacío");
  await ir("catalogo/nuevo");
  await pg.fill("#pf-nombre", "Agua Sol");
  await pg.click("button[data-a=agregar-una]");
  await pg.locator('#pf-var [data-i="0"][data-k="tamano"]').fill("500 ml");
  await pg.locator('#pf-var [data-i="0"][data-k="unidades"]').fill("24");
  await pg.locator('#pf-var [data-i="0"][data-k="precio"]').fill("7.50");
  await pg.click("button[data-a=guardar]");
  await pg.waitForFunction(() => /#\/catalogo\/P/.test(location.hash));
  assert.equal(await pg.evaluate(() => LP.datos.productos().length), 1);
  await ir("pos/nueva");
  await pg.fill("#pos-q", "agua sol");
  await pg.waitForTimeout(300);
  await pg.locator(".renglon-var", { hasText: "Agua Sol" }).first().click();
  await modal().locator('.teclado button[data-k="4"]').click();
  await modal().locator(".modal-pie button", { hasText: "Agregar al ticket" }).click();
  await elegirMetodo(pg, "Efectivo");
  await pg.click("#pos-cobrar");
  await pg.waitForSelector(".modal #vp-papel");
  await expect(pg.locator("#vp-papel")).toContainText("Distribuidora Sol");
  assert.equal(await pg.locator("#vp-papel img").count(), 1, "el logo sale en el encabezado del recibo");
  assert.ok(!(await pg.locator("#vp-papel").innerText()).includes("Popular"));
  assert.equal(await pg.evaluate(() => LP.datos.ventas()[0].total), 3000);
  await pg.screenshot({ path: path.join(CAP, `${nombre}-marca-recibo.png`) });
  paso("Catálogo vacío → producto nuevo → venta de 4 cajas ($30.00); recibo con nombre y logo de la empresa");
  await modal().locator(".modal-x").click();

  // ---------- 2) change colors and logo in Settings ----------
  await ir("config/empresa");
  await pg.waitForSelector("#ce-c1");
  await pg.fill("#ce-c1", "#1D3557");
  await pg.fill("#ce-c2", "#E63946");
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
    "rgb(29, 53, 87)"
  );
  await pg.fill("#ce-corto", "Sol");
  await pg.locator("#ce-logo").setInputFiles(logo);
  await pg.waitForSelector("#ce-logo-vista img");
  await pg.locator("#sec-empresa [data-g]").click();
  await pg.waitForTimeout(300);
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
    "rgb(29, 53, 87)"
  );
  assert.equal(await pg.evaluate(() => document.querySelector(".marca-nombre")!.textContent), "SOL");
  assert.equal(await pg.locator("#marca-logo").count(), 1);
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--acento").trim()),
    "#E63946"
  );
  // unsaved, the preview is undone on leaving
  await pg.fill("#ce-c1", "#000000");
  await ir("inicio");
  await pg.waitForTimeout(300);
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
    "rgb(29, 53, 87)"
  );
  paso("Configuración → Empresa: colores, nombre corto y logo cambian la barra; lo no guardado se deshace");

  // tax with an editable name
  await ir("config/impuestos");
  await expect(pg.locator("#sec-impuestos")).toContainText("Cobrar impuesto a bebidas por onza");
  assert.ok(!(await pg.locator("#sec-impuestos").innerText()).includes("Philadelphia"));
  await pg.fill("#cx-sodan", "Impuesto Bebidas FL");
  await pg.locator("#sec-impuestos [data-g]").click();
  await ir("pos/nueva");
  await expect(pg.locator("#pos-totales")).toContainText("Impuesto Bebidas FL");
  paso("Impuesto a bebidas por onza: nombre editable, sin textos de Philadelphia");
  // a new customer takes city and state from the brand
  await ir("clientes/nuevo");
  assert.ok((await pg.inputValue("#cf-ciudad")) === "Miami" && (await pg.inputValue("#cf-estado")) === "FL");
  paso("Cliente nuevo: ciudad y estado salen de la marca (Miami, FL)");
  await ctx.close();

  // ---------- 3) installation with La Popular's data ----------
  ({ ctx, pg } = await nuevo(nav, false, errores));
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  await pg.waitForTimeout(500);
  assert.equal(await pg.locator("#as-nombre").count(), 0);
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
    "rgb(18, 38, 63)"
  );
  assert.equal(await pg.evaluate(() => document.querySelector(".marca-nombre")!.textContent), "LA POPULAR");
  assert.equal(await pg.evaluate(() => document.querySelector(".marca-sub")!.textContent), "DISTRIBUIDOR MAYORISTA");
  assert.equal(await pg.evaluate(() => document.title), "La Popular · Ventas");
  assert.ok(
    (await pg.evaluate(() => document.documentElement.style.cssText)) === "" ||
      !(await pg.evaluate(() => document.documentElement.style.cssText)).includes("--barra")
  );
  assert.equal(
    await pg.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--acento").trim()),
    "#C0520A"
  ); // factory orange darkened for accessibility (white text ≥ 4.5:1); the brand one #F0761E stays in the configuration
  assert.equal(await pg.evaluate(() => LP.datos.config().empresa.nombre), "La Popular Distribuidora");
  assert.ok((await pg.evaluate(() => LP.datos.productos().length)) > 100);
  assert.equal(await pg.locator("#marca-logo").count(), 0);
  paso(
    'Instalación con datos de La Popular: #12263F / #F0761E, "LA POPULAR", título y catálogo igual que antes, sin asistente'
  );
  // second opening (data already saved): also the same
  await pg.waitForTimeout(800);
  await pg.reload();
  await pg.waitForSelector("body.listo");
  await pg.waitForTimeout(300);
  assert.ok(
    (await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor)) ===
      "rgb(18, 38, 63)" && (await pg.locator("#as-nombre").count()) === 0
  );
  assert.equal(await pg.evaluate(() => document.querySelector(".marca-nombre")!.textContent), "LA POPULAR");
  paso("Al reabrir sigue igual");
  await ctx.close();

  assert.ok(!errores.length, "Errores de consola: " + JSON.stringify(errores));
  paso("0 errores de consola");
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== marca: ${rutas[c]} ==`);
      try {
        await correr(c, "file://" + rutas[c], nav);
        console.log("  OK");
      } catch (e) {
        fallas++;
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
