/*
  pruebas/e2e_reportes.mts — Reports screen (js/30-reportes.js) in Chrome with Playwright.
  Like e2e_login: ALL calls to Supabase go to an in-memory fake server (never a real Supabase); any other request is blocked.
  Data: the invented demo material (LP.datos.cargarDemo with a fixed window.LP_SEMILLA_EJEMPLO) and sales created by the test. Nothing from La Popular.
  Usage: node pruebas/e2e_reportes.mts [index|dist]
  Cases: the owner opens Reports from Home (English) → figures, accessible tables (caption, th scope, focusable region) · changes period ·
         exports a CSV (headers, BOM) · receivables by age, below list price and payments by method · in Spanish ·
         desktop and phone screenshots · a restricted salesperson (own sales of the day, no costs or balances) sees no one else's sales or costs ·
         0 console errors and 0 requests to other servers.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { RAIZ, CAP } = L;
const INGLES = 'window.LP_IDIOMA_INICIAL = "en"; window.LP_SEMILLA_EJEMPLO = 4242;';
// Fixed browser clock: the reports depend on today's date. On the 1st, "this month" has a single day and the chart is not drawn
// (it needs more than one day), so the test used to fail on the first day of every month. A Wednesday in mid-month; time keeps running.
const AHORA = "2026-11-18T15:30:00";

async function ir(pg: Page, ruta: string, selector: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = r;
  }, ruta);
  await pg.waitForSelector(selector);
}

async function periodo(pg: Page, valor: string): Promise<void> {
  await pg.selectOption("#rep-periodo", valor);
  await pg.waitForTimeout(150);
}

async function vista(pg: Page, v: string): Promise<void> {
  await pg.click(`[data-vista="${v}"]`);
  await pg.waitForTimeout(120);
  assert.equal(await pg.getAttribute(`[data-vista="${v}"]`, "aria-pressed"), "true");
}

async function texto(pg: Page): Promise<string> {
  return pg.innerText("#contenido");
}

async function leer(d: import("playwright").Download): Promise<string> {
  return fs.readFileSync((await d.path()) as string, "utf-8");
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const usuarios = {
    "dueno@x.com": { clave: "clave1234", nombre: "Dora Owner" },
    "vende@x.com": { clave: "clave1234", nombre: "Vera Seller" },
  };
  const falso = new L.Falso(usuarios, {
    "dueno@x.com": [{ ...M1, rol: "dueno" }],
    "vende@x.com": [{ ...M1, rol: "vendedor" }],
  });
  const errores: string[] = [];

  // ---- 1) owner, English, invented demo material ----
  {
    const { ctx, pg, errores: errs } = await L.nuevo(nav, falso, INGLES);
    await pg.clock.install({ time: AHORA });
    await L.entrar(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    assert.equal(await pg.evaluate(() => LP.i18n.idioma()), "en");
    assert.equal(await pg.evaluate(() => LP.datos.cargarDemo()), true);
    // a test sale below list price (the test makes it with a demo product for the generic customer: it does not go to the server)
    await pg.evaluate(() => {
      const D = LP.datos,
        p = D.productos().filter((p: any) => p.demo)[0],
        v = p.variantes.filter((v: any) => v.precio > 0)[0];
      D.registrarVenta(
        {
          tipo: "venta",
          clienteId: "CL-0000",
          lineas: [
            { productoId: p.id, varianteId: v.id, descripcion: D.descripcion(p, v), cajas: 3, precio: v.precio - 100 },
          ],
        },
        { metodo: "Crédito" }
      );
    });
    assert.equal(await pg.evaluate(() => LP.datos.cola().ops.length), 0);
    await ir(pg, "#/inicio", "#ini-reportes");
    await pg.click("#ini-reportes");
    await pg.waitForSelector("#rep-periodo");
    assert.equal(await pg.evaluate(() => location.hash), "#/reportes");
    await expect(pg.locator("#titulo")).toHaveText("Reports");
    assert.equal(await pg.inputValue("#rep-periodo"), "hoy");
    await expect(pg.locator("#rep-info")).toContainText("demo data");
    const hoy_tickets: number = await pg.evaluate(
      () => LP.reportes.calcular(Object.assign({}, LP.reportes.rango("hoy"))).resumen.tickets
    );
    assert.ok(hoy_tickets >= 3, String(hoy_tickets));
    let t = await texto(pg);
    for (const s of [
      "Sales by day",
      "Sales by sales rep",
      "Sales by product",
      "Sales by customer",
      "Gross margin",
      "Average ticket",
    ]) {
      assert.ok(t.toLowerCase().includes(s.toLowerCase()), JSON.stringify([s, t.slice(0, 400)]));
    }
    paso(
      "Inicio → Reports (inglés): hoy, cifras, por día / vendedor / producto / cliente y margen para el dueño; aviso de material de prueba"
    );

    // accessible tables: caption, headers with scope, keyboard-focusable region
    const info: any[] = await pg.evaluate(() =>
      [...document.querySelectorAll("#rep-cuerpo table")].map((t: any) => ({
        cap: !!t.querySelector("caption"),
        col:
          t.querySelectorAll("thead th[scope=col]").length === t.querySelectorAll("thead th").length &&
          t.querySelectorAll("thead th").length > 0,
        fila: [...t.querySelectorAll("tbody tr")].every((r: any) => r.firstElementChild.matches("th[scope=row]")),
        region:
          t.closest("[role=region]") &&
          t.closest("[role=region]").tabIndex === 0 &&
          !!document.getElementById(t.closest("[role=region]").getAttribute("aria-labelledby")),
      }))
    );
    assert.ok(info.length === 4 && info.every((x) => x.cap && x.col && x.fila && x.region), JSON.stringify(info));
    await pg.focus("#rep-periodo");
    for (let i = 0; i < 12; i++) {
      await pg.keyboard.press("Tab");
      if ((await pg.evaluate(() => document.activeElement!.getAttribute("role"))) === "region") break;
    }
    assert.equal(
      await pg.evaluate(() => document.activeElement!.getAttribute("role")),
      "region",
      await pg.evaluate(() => document.activeElement!.outerHTML.slice(0, 120))
    );
    assert.ok([0, 1].includes(await pg.locator("#rep-cuerpo svg.rep-grafica[role=img]").count()));
    paso("Tablas accesibles: caption, th scope=col/row y cada tabla en una región que se alcanza con Tab");

    // change period
    await periodo(pg, "mes");
    const mes = await pg.evaluate(() => LP.reportes.calcular(LP.reportes.rango("mes")).resumen);
    assert.ok(mes["tickets"] >= hoy_tickets);
    assert.ok((await pg.locator("#rep-cuerpo svg.rep-grafica rect").count()) >= 1);
    await expect(pg.locator(".rep-cifras .valor").nth(1)).toHaveText(String(mes["tickets"]));
    await periodo(pg, "rango");
    await expect(pg.locator("#rep-desde")).toBeVisible();
    await pg.fill("#rep-desde", "2020-01-01");
    await pg.dispatchEvent("#rep-desde", "change");
    await pg.waitForTimeout(150);
    const todos: number = await pg.evaluate(
      () => LP.datos.ventas().filter((v: any) => v.tipo === "venta" && v.estado !== "anulada").length
    );
    await expect(pg.locator(".rep-cifras .valor").nth(1)).toHaveText(String(todos));
    await periodo(pg, "mesPasado");
    await expect(pg.locator("#rep-desde")).toBeHidden();
    await periodo(pg, "mes");
    paso(
      "Cambiar periodo: este mes (con gráfica), rango personalizado (todas las ventas), mes pasado; las cifras cambian"
    );

    // export CSV
    const [d] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="dias"]')]);
    const nombre_csv = d.suggestedFilename();
    const contenido = await leer(d);
    assert.match(nombre_csv, /^[a-z0-9-]+-report-dias-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.csv$/, nombre_csv);
    assert.ok(contenido.startsWith("﻿Day,Tickets,") && contenido.split("\r\n").length - 1 >= 1, contenido.slice(0, 80));
    await expect(pg.locator(".toast").last()).toContainText("Exported");
    const [d2] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="productos"]')]);
    const prod = await leer(d2);
    assert.ok(prod.startsWith("﻿Product,") && prod.split("\r\n")[0].includes("Gross margin"), prod.slice(0, 120));
    paso("Exportar CSV: por día y por producto (con costo y margen para el dueño), con BOM y nombre con el periodo");

    // receivables, below list, payments
    await vista(pg, "cartera");
    t = await texto(pg);
    for (const s of ["0–7 days", "8–30 days", "31–60 days", "Over 60 days", "Receivables by age"]) {
      assert.ok(t.includes(s), s);
    }
    const tramos: number[] = await pg.evaluate(() => LP.reportes.calcular(LP.reportes.rango("mes")).cartera.tramos);
    assert.ok(tramos.reduce((a, b) => a + b, 0) > 0, JSON.stringify(tramos));
    await vista(pg, "bajo");
    t = await texto(pg);
    assert.ok(
      t.includes("Sales below list price") &&
        t.includes("Price change or discount") &&
        (await pg.locator("#rep-c-bajo").count()) === 1,
      t.slice(0, 400)
    );
    await vista(pg, "cobros");
    t = await texto(pg);
    assert.ok(t.includes("Payments by method") && t.includes("Zelle"), t.slice(0, 400));
    assert.ok(!t.includes("Efectivo") && (t.includes("Cash") || t.includes("Check")), t.slice(0, 400));
    const [d3] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="cobros"]')]);
    assert.ok((await leer(d3)).startsWith("﻿Method,Payments,Total"));
    paso(
      "Receivables (4 tramos y por cliente), Below list price (con motivo) y Payments por forma de pago (valores traducidos) + CSV"
    );

    // screenshots (English, invented material)
    if (nombre === "index") {
      await vista(pg, "ventas");
      await pg.evaluate(() => {
        document.getElementById("toasts")!.innerHTML = "";
      });
      await pg.screenshot({ path: path.join(CAP, "reportes-escritorio.png"), fullPage: true });
      await pg.setViewportSize({ width: 390, height: 844 });
      await pg.waitForTimeout(250);
      assert.ok(
        await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        "la pantalla se ensancha en el teléfono"
      );
      await pg.screenshot({ path: path.join(CAP, "reportes-telefono.png"), fullPage: false });
      await pg.setViewportSize({ width: 1194, height: 834 });
      paso(
        "Capturas: pruebas/capturas/reportes-escritorio.png y reportes-telefono.png (sin desbordar el ancho del teléfono)"
      );
    }

    // Spanish
    await pg.evaluate(() => LP.i18n.cambiar("es"));
    await pg.waitForSelector("#rep-periodo");
    await expect(pg.locator("#titulo")).toHaveText("Reportes");
    await vista(pg, "ventas");
    t = await texto(pg);
    assert.ok(
      t.includes("Ventas por día") && t.includes("Margen bruto") && !t.includes("Sales by day"),
      t.slice(0, 300)
    );
    await vista(pg, "cartera");
    assert.ok((await texto(pg)).includes("Cartera por antigüedad") && (await texto(pg)).includes("Más de 60 días"));
    await vista(pg, "cobros");
    assert.ok((await texto(pg)).includes("Cobros por forma de pago"));
    await pg.evaluate(() => LP.i18n.cambiar("en"));
    paso("En español: Reportes, Ventas por día, Cartera por antigüedad, Cobros por forma de pago");

    // Settings also leads to Reports
    await ir(pg, "#/config/respaldo", "#cfg-reportes");
    await pg.click("#cfg-reportes");
    await pg.waitForSelector("#rep-periodo");
    paso("Configuración → Data backup → Open reports");
    assert.ok(
      !falso.llamadas.filter((c) => /routero_(venta_confirmar|abono_registrar|aplicar)$/.test(c[1])).length,
      "el material de prueba no sale al servidor"
    );
    errores.push(...errs);
    await ctx.close();
  }

  // ---- 2) restricted salesperson: own sales of the day, no costs or balances ----
  {
    const { ctx, pg, errores: errs } = await L.nuevo(nav, falso, INGLES);
    await pg.clock.install({ time: AHORA });
    await L.entrar(pg, url, "vende@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await L.productoReal(pg);
    await pg.evaluate(() => {
      LP.datos.productos()[0].variantes[0].costo = 700;
    }); // there is a cost on the device, but the profile cannot see it
    const mk = ([vend, usuario, precio, cajas]: [string, string | null, number, number]) => {
      const D = LP.datos,
        p = D.productos()[0],
        v = p.variantes[0];
      const c = D.config();
      const ant = c.vendedorActual;
      c.vendedorActual = vend;
      D.guardarConfig(c);
      D.registrarVenta(
        {
          tipo: "venta",
          clienteId: "CL-0000",
          lineas: [{ productoId: p.id, varianteId: v.id, descripcion: "Item", cajas: cajas, precio: precio }],
        },
        { metodo: "Crédito" }
      );
      if (usuario) D.ventas()[D.ventas().length - 1].creadaPor = usuario;
      c.vendedorActual = ant;
      D.guardarConfig(c);
    };
    const vender = (a: [string, string | null, number, number]) => pg.evaluate(mk, a);
    await vender(["Vera Seller", null, 1500, 2]); // hers
    await vender(["Other Person", "u-otra", 1000, 7]); // someone else's and below list
    await vender(["Vera Seller", "u-otra", 900, 5]); // someone else's with her same name
    await pg.evaluate(() => {
      const v = LP.datos.ventas()[0];
      v.fecha = new Date(Date.now() - 3 * 86400000).toISOString();
    }); // ...and one of hers from another day
    await vender(["Vera Seller", null, 1500, 1]);
    assert.equal(await pg.evaluate(() => LP.permisos.puede("costos:ver")), false);
    assert.equal(await pg.evaluate(() => LP.permisos.alcance()), "propias_dia");
    await ir(pg, "#/inicio", "#ini-reportes");
    await pg.click("#ini-reportes");
    await pg.waitForSelector("#rep-periodo");
    await expect(pg.locator("#rep-info")).toContainText("Only the sales you made today");
    await periodo(pg, "mes");
    let t = await texto(pg);
    await expect(pg.locator(".rep-cifras .valor").nth(1)).toHaveText("1");
    await expect(pg.locator(".rep-cifras .valor").nth(2)).toHaveText("1");
    assert.ok(!t.includes("Other Person") && !t.includes("Gross margin") && !t.includes("Cost"), t.slice(0, 500));
    assert.equal(await pg.locator('[data-vista="cartera"]').count(), 0, "sin ver:pagos no hay cartera");
    assert.equal(await pg.locator('[data-vista="cobros"]').count(), 1);
    await vista(pg, "bajo");
    t = await texto(pg);
    assert.ok(!t.includes("Other Person") && t.includes("No sales below list price"), t.slice(0, 300));
    await vista(pg, "ventas");
    const [d4] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="productos"]')]);
    const cab = (await leer(d4)).split("\r\n");
    assert.ok(
      cab[0] === "﻿Product,Units,Amount" ||
        (cab[0].startsWith("﻿Product,") && !cab[0].includes("Cost") && !cab[0].includes("margin")),
      cab[0]
    );
    assert.ok(cab.length === 2 && cab[1].includes(",1,"), JSON.stringify(cab));
    await ir(pg, "#/ventas", "#v-tabla");
    assert.ok(!(await texto(pg)).includes("Other Person"));
    paso(
      "Vendedor (propias del día, sin costos ni ver:pagos): 1 venta (la suya de hoy), sin ajenas ni con su mismo nombre, sin costo/margen, sin cartera; CSV sin columnas de costo"
    );
    errores.push(...errs);
    await ctx.close();
  }

  assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
  assert.ok(!errores.length, `Errores de consola: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 peticiones a otros servidores y 0 errores de consola");
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== reportes: ${rutas[c]} ==`);
      try {
        await correr(c, "file://" + rutas[c], nav);
        console.log("  OK");
      } catch (e) {
        fallas++;
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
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
