/*
  tests/e2e_reports.mts — Reports screen (js/30-reports.js) in Chrome with Playwright.
  Like e2e_login: ALL calls to Supabase go to an in-memory fake server (never a real Supabase); any other request is blocked.
  Data: the invented demo material (LP.datos.cargarDemo with a fixed window.LP_SEMILLA_EJEMPLO) and sales created by the test. Nothing from La Popular.
  Usage: node tests/e2e_reports.mts [index|dist]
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
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { APP_ROOT: ROOT, CAP } = L;
const ENGLISH = 'window.LP_IDIOMA_INICIAL = "en"; window.LP_SEMILLA_EJEMPLO = 4242;';
// Fixed browser clock: the reports depend on today's date. On the 1st, "this month" has a single day and the chart is not drawn
// (it needs more than one day), so the test used to fail on the first day of every month. A Wednesday in mid-month; time keeps running.
const NOW = "2026-11-18T15:30:00";

async function go(pg: Page, route: string, selector: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = r;
  }, route);
  await pg.waitForSelector(selector);
}

async function period(pg: Page, value: string): Promise<void> {
  await pg.selectOption("#rep-periodo", value);
  await pg.waitForTimeout(150);
}

async function view(pg: Page, v: string): Promise<void> {
  await pg.click(`[data-vista="${v}"]`);
  await pg.waitForTimeout(120);
  assert.equal(await pg.getAttribute(`[data-vista="${v}"]`, "aria-pressed"), "true");
}

async function text(pg: Page): Promise<string> {
  return pg.innerText("#contenido");
}

async function read(d: import("playwright").Download): Promise<string> {
  return fs.readFileSync((await d.path()) as string, "utf-8");
}

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const users = {
    "dueno@x.com": { clave: "clave1234", nombre: "Dora Owner" },
    "vende@x.com": { clave: "clave1234", nombre: "Vera Seller" },
  };
  const fake = new L.FakeServer(users, {
    "dueno@x.com": [{ ...M1, rol: "dueno" }],
    "vende@x.com": [{ ...M1, rol: "vendedor" }],
  });
  const errors: string[] = [];

  // ---- 1) owner, English, invented demo material ----
  {
    const { ctx, pg, errores: errs } = await L.newSession(nav, fake, ENGLISH);
    await pg.clock.install({ time: NOW });
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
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
    await go(pg, "#/inicio", "#ini-reportes");
    await pg.click("#ini-reportes");
    await pg.waitForSelector("#rep-periodo");
    assert.equal(await pg.evaluate(() => location.hash), "#/reportes");
    await expect(pg.locator("#titulo")).toHaveText("Reports");
    assert.equal(await pg.inputValue("#rep-periodo"), "hoy");
    await expect(pg.locator("#rep-info")).toContainText("demo data");
    const today_tickets: number = await pg.evaluate(
      () => LP.reportes.calcular(Object.assign({}, LP.reportes.rango("hoy"))).resumen.tickets
    );
    assert.ok(today_tickets >= 3, String(today_tickets));
    let t = await text(pg);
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
    step(
      "Home → Reports (English): today, figures, by day / salesperson / product / customer and margin for the owner; test material notice"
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
    step("Accessible tables: caption, th scope=col/row and each table in a region reachable with Tab");

    // change period
    await period(pg, "mes");
    const month = await pg.evaluate(() => LP.reportes.calcular(LP.reportes.rango("mes")).resumen);
    assert.ok(month["tickets"] >= today_tickets);
    assert.ok((await pg.locator("#rep-cuerpo svg.rep-grafica rect").count()) >= 1);
    await expect(pg.locator(".rep-cifras .valor").nth(1)).toHaveText(String(month["tickets"]));
    await period(pg, "rango");
    await expect(pg.locator("#rep-desde")).toBeVisible();
    await pg.fill("#rep-desde", "2020-01-01");
    await pg.dispatchEvent("#rep-desde", "change");
    await pg.waitForTimeout(150);
    const all: number = await pg.evaluate(
      () => LP.datos.ventas().filter((v: any) => v.tipo === "venta" && v.estado !== "anulada").length
    );
    await expect(pg.locator(".rep-cifras .valor").nth(1)).toHaveText(String(all));
    await period(pg, "mesPasado");
    await expect(pg.locator("#rep-desde")).toBeHidden();
    await period(pg, "mes");
    step("Change period: this month (with a chart), custom range (all sales), last month; the figures change");

    // export CSV
    const [d] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="dias"]')]);
    const csv_name = d.suggestedFilename();
    const content = await read(d);
    assert.match(csv_name, /^[a-z0-9-]+-report-dias-\d{4}-\d{2}-01_\d{4}-\d{2}-\d{2}\.csv$/, csv_name);
    assert.ok(content.startsWith("﻿Day,Tickets,") && content.split("\r\n").length - 1 >= 1, content.slice(0, 80));
    await expect(pg.locator(".toast").last()).toContainText("Exported");
    const [d2] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="productos"]')]);
    const prod = await read(d2);
    assert.ok(prod.startsWith("﻿Product,") && prod.split("\r\n")[0].includes("Gross margin"), prod.slice(0, 120));
    step("Export CSV: by day and by product (with cost and margin for the owner), with BOM and a name with the period");

    // receivables, below list, payments
    await view(pg, "cartera");
    t = await text(pg);
    for (const s of ["0–7 days", "8–30 days", "31–60 days", "Over 60 days", "Receivables by age"]) {
      assert.ok(t.includes(s), s);
    }
    const segments: number[] = await pg.evaluate(() => LP.reportes.calcular(LP.reportes.rango("mes")).cartera.tramos);
    assert.ok(segments.reduce((a, b) => a + b, 0) > 0, JSON.stringify(segments));
    await view(pg, "bajo");
    t = await text(pg);
    assert.ok(
      t.includes("Sales below list price") &&
        t.includes("Price change or discount") &&
        (await pg.locator("#rep-c-bajo").count()) === 1,
      t.slice(0, 400)
    );
    await view(pg, "cobros");
    t = await text(pg);
    assert.ok(t.includes("Payments by method") && t.includes("Zelle"), t.slice(0, 400));
    assert.ok(!t.includes("Efectivo") && (t.includes("Cash") || t.includes("Check")), t.slice(0, 400));
    const [d3] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="cobros"]')]);
    assert.ok((await read(d3)).startsWith("﻿Method,Payments,Total"));
    step(
      "Receivables (4 brackets and per customer), Below list price (with reason) and Payments by payment method (translated values) + CSV"
    );

    // screenshots (English, invented material)
    if (name === "index") {
      await view(pg, "ventas");
      await pg.evaluate(() => {
        document.getElementById("toasts")!.innerHTML = "";
      });
      await pg.screenshot({ path: path.join(CAP, "reportes-escritorio.png"), fullPage: true });
      await pg.setViewportSize({ width: 390, height: 844 });
      await pg.waitForTimeout(250);
      assert.ok(
        await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        "the screen widens on the phone"
      );
      await pg.screenshot({ path: path.join(CAP, "reportes-telefono.png"), fullPage: false });
      await pg.setViewportSize({ width: 1194, height: 834 });
      step(
        "Screenshots: tests/screenshots/reportes-escritorio.png and reportes-telefono.png (without overflowing the phone's width)"
      );
    }

    // Spanish
    await pg.evaluate(() => LP.i18n.cambiar("es"));
    await pg.waitForSelector("#rep-periodo");
    await expect(pg.locator("#titulo")).toHaveText("Reportes");
    await view(pg, "ventas");
    t = await text(pg);
    assert.ok(
      t.includes("Ventas por día") && t.includes("Margen bruto") && !t.includes("Sales by day"),
      t.slice(0, 300)
    );
    await view(pg, "cartera");
    assert.ok((await text(pg)).includes("Cartera por antigüedad") && (await text(pg)).includes("Más de 60 días"));
    await view(pg, "cobros");
    assert.ok((await text(pg)).includes("Cobros por forma de pago"));
    await pg.evaluate(() => LP.i18n.cambiar("en"));
    step("In Spanish: Reportes, Ventas por día, Cartera por antigüedad, Cobros por forma de pago");

    // Settings also leads to Reports
    await go(pg, "#/config/respaldo", "#cfg-reportes");
    await pg.click("#cfg-reportes");
    await pg.waitForSelector("#rep-periodo");
    step("Settings → Data backup → Open reports");
    assert.ok(
      !fake.llamadas.filter((c) => /routero_(venta_confirmar|abono_registrar|aplicar)$/.test(c[1])).length,
      "the test material doesn't go out to the server"
    );
    errors.push(...errs);
    await ctx.close();
  }

  // ---- 2) restricted salesperson: own sales of the day, no costs or balances ----
  {
    const { ctx, pg, errores: errs } = await L.newSession(nav, fake, ENGLISH);
    await pg.clock.install({ time: NOW });
    await L.signIn(pg, url, "vende@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await L.realProduct(pg);
    await pg.evaluate(() => {
      LP.datos.productos()[0].variantes[0].costo = 700;
    }); // there is a cost on the device, but the profile cannot see it
    const mk = ([seller, user, price, boxes]: [string, string | null, number, number]) => {
      const D = LP.datos,
        p = D.productos()[0],
        v = p.variantes[0];
      const c = D.config();
      const prev = c.vendedorActual;
      c.vendedorActual = seller;
      D.guardarConfig(c);
      D.registrarVenta(
        {
          tipo: "venta",
          clienteId: "CL-0000",
          lineas: [{ productoId: p.id, varianteId: v.id, descripcion: "Item", cajas: boxes, precio: price }],
        },
        { metodo: "Crédito" }
      );
      if (user) D.ventas()[D.ventas().length - 1].creadaPor = user;
      c.vendedorActual = prev;
      D.guardarConfig(c);
    };
    const sell = (a: [string, string | null, number, number]) => pg.evaluate(mk, a);
    await sell(["Vera Seller", null, 1500, 2]); // hers
    await sell(["Other Person", "u-otra", 1000, 7]); // someone else's and below list
    await sell(["Vera Seller", "u-otra", 900, 5]); // someone else's with her same name
    await pg.evaluate(() => {
      const v = LP.datos.ventas()[0];
      v.fecha = new Date(Date.now() - 3 * 86400000).toISOString();
    }); // ...and one of hers from another day
    await sell(["Vera Seller", null, 1500, 1]);
    assert.equal(await pg.evaluate(() => LP.permisos.puede("costos:ver")), false);
    assert.equal(await pg.evaluate(() => LP.permisos.alcance()), "propias_dia");
    await go(pg, "#/inicio", "#ini-reportes");
    await pg.click("#ini-reportes");
    await pg.waitForSelector("#rep-periodo");
    await expect(pg.locator("#rep-info")).toContainText("Only the sales you made today");
    await period(pg, "mes");
    let t = await text(pg);
    await expect(pg.locator(".rep-cifras .valor").nth(1)).toHaveText("1");
    await expect(pg.locator(".rep-cifras .valor").nth(2)).toHaveText("1");
    assert.ok(!t.includes("Other Person") && !t.includes("Gross margin") && !t.includes("Cost"), t.slice(0, 500));
    assert.equal(await pg.locator('[data-vista="cartera"]').count(), 0, "without ver:pagos there are no receivables");
    assert.equal(await pg.locator('[data-vista="cobros"]').count(), 1);
    await view(pg, "bajo");
    t = await text(pg);
    assert.ok(!t.includes("Other Person") && t.includes("No sales below list price"), t.slice(0, 300));
    await view(pg, "ventas");
    const [d4] = await Promise.all([pg.waitForEvent("download"), pg.click('[data-csv="productos"]')]);
    const header = (await read(d4)).split("\r\n");
    assert.ok(
      header[0] === "﻿Product,Units,Amount" ||
        (header[0].startsWith("﻿Product,") && !header[0].includes("Cost") && !header[0].includes("margin")),
      header[0]
    );
    assert.ok(header.length === 2 && header[1].includes(",1,"), JSON.stringify(header));
    await go(pg, "#/ventas", "#v-tabla");
    assert.ok(!(await text(pg)).includes("Other Person"));
    step(
      "Salesperson (own sales of the day, no costs or ver:pagos): 1 sale (theirs from today), none from others or with the same name, no cost/margin, no receivables; CSV without cost columns"
    );
    errors.push(...errs);
    await ctx.close();
  }

  assert.ok(!fake.externas.length, JSON.stringify(fake.externas.slice(0, 5)));
  assert.ok(!errors.length, `Errores de consola: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 requests to other servers and 0 console errors");
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== reportes: ${routes[c]} ==`);
      try {
        await run(c, "file://" + routes[c], nav);
        console.log("  OK");
      } catch (e) {
        failures++;
        console.log(`  FAIL: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!failures ? "ALL GREEN" : `${failures} with failures`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
