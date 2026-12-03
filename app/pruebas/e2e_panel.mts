/* Panel: simulated RPC, permissions, periods, modules, focus and errors. Never the real Supabase. */
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

class Panel extends L.Falso {
  paneles: L.Json[] = [];
  falla = false;

  constructor() {
    super(
      Object.fromEntries(["dueno@x.com", "vende@x.com"].map((c) => [c, { clave: "clave1234", nombre: "Persona" }])),
      Object.fromEntries(
        [
          ["dueno@x.com", "dueno"],
          ["vende@x.com", "vendedor"],
        ].map(([c, r]) => [c, [{ empresa_id: "e-1", empresa: "Empresa de prueba", rol: r, marca: {} }]])
      )
    );
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    if (!req.url().includes("/rpc/routero_panel")) return super.manejar(route, req);
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
    const args = JSON.parse(req.postData() || "{}");
    this.paneles.push(args);
    const data = {
      periodo: args.p_periodo,
      desde: "2026-11-01",
      hasta: "2026-11-21",
      zona: "America/New_York",
      modulos: { cobros: true, entregas: true },
      resumen: {
        ventas: 2,
        total_centavos: 12345,
        unidades: 8,
        cobrado_centavos: 2345,
        saldo_centavos: 10000,
        cobros_periodo_centavos: 5000,
        entregadas: 1,
        pendientes: 1,
        incidencias: 0,
      },
      vendedores: [
        {
          nombre: "Persona <segura>",
          ventas: 2,
          total_centavos: 12345,
          unidades: 8,
          cobrado_centavos: 2345,
          saldo_centavos: 10000,
          bajo_lista: 1,
          precio_especial: 1,
          cambio_manual: 0,
        },
      ],
      choferes: [
        {
          nombre: "Reparto",
          ventas: 1,
          total_centavos: 5000,
          unidades: 2,
          cobrado_centavos: 0,
          saldo_centavos: 5000,
          entregadas: 0,
          pendientes: 1,
          incidencias: 0,
        },
      ],
    };
    return route.fulfill({
      status: this.falla ? 503 : 200,
      headers: { ...L.CORS, "content-type": "application/json" },
      body: JSON.stringify(this.falla ? { message: "sin red" } : data),
    });
  }
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  {
    const falso = new Panel();
    const { ctx, pg, errores } = await L.nuevo(nav, falso);
    await L.entrar(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.click('a[href="#/panel"]');
    await expect(pg.locator("#panel-cifras")).toContainText("$123.45");
    await expect(pg.locator("#panel-cifras")).toContainText("Persona <segura>");
    for (const periodo of ["semana", "mes"]) {
      await pg.selectOption("#panel-periodo", periodo);
      await expect(pg.locator("#panel-estado")).toContainText("Actualizado");
      assert.equal(falso.paneles.at(-1).p_periodo, periodo);
    }
    // It can also be used on a phone; the tables scroll on their own.
    await pg.setViewportSize({ width: 390, height: 844 });
    assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const antes = falso.paneles.length;
    await pg.evaluate(() => window.dispatchEvent(new Event("focus")));
    await pg.waitForFunction(() => document.querySelector("#panel-estado")!.textContent!.startsWith("Actualizado"));
    await pg.waitForTimeout(400);
    assert.ok(falso.paneles.length > antes);
    falso.falla = true;
    await pg.click("#panel-refrescar");
    await expect(pg.locator("#panel-estado")).toContainText("No se pudo");
    await expect(pg.locator("#panel-cifras")).toBeEmpty();
    falso.falla = false;
    await pg.click("#panel-refrescar");
    await expect(pg.locator("#panel-cifras")).toContainText("$123.45");
    await pg.evaluate(() => {
      var cfg = LP.datos.config();
      cfg.personalizacion = LP.pers.fusionar(cfg.personalizacion || {}, {
        modulos: { cobros: false, entregas: false },
      });
      LP.pers.refrescar();
      LP.ui.refrescar();
    });
    await expect(pg.locator("#panel-estado")).toContainText("Actualizado");
    await expect(pg.locator("#panel-cifras")).not.toContainText("Saldo actual");
    await expect(pg.locator("#panel-cifras")).not.toContainText("Por chofer");
    await pg.screenshot({ path: path.join(L.CAP, nombre + "-panel.png") });
    assert.ok(!errores.length, JSON.stringify(errores));
    assert.ok(!falso.externas.length, JSON.stringify(falso.externas));
    await ctx.close();
  }
  {
    const falso = new Panel();
    const { ctx, pg } = await L.nuevo(nav, falso);
    await L.entrar(pg, url, "vende@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    assert.equal(await pg.locator('a[href="#/panel"]').count(), 0);
    await pg.evaluate(() => {
      location.hash = "#/panel";
    });
    await pg.waitForTimeout(300);
    assert.notEqual(await pg.evaluate(() => location.hash), "#/panel");
    assert.ok(!falso.paneles.length);
    assert.ok(!falso.externas.length);
    await ctx.close();
    console.log("✓ " + nombre + ": panel, periodos, permisos, módulos, error y foco");
  }
}

async function main(): Promise<void> {
  const nav = await chromium.launch({
    executablePath: process.env.ROUTERO_CHROME || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
    for (const cual of cuales) {
      await correr(cual, "file://" + (cual === "index" ? rutaIndex() : path.join(L.RAIZ, "dist/index.html")), nav);
    }
  } finally {
    await nav.close();
  }
}

if (import.meta.main) {
  await main();
}
