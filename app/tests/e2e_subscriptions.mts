/* Subscription UI with Supabase simulated; no accounts, charges or remote SQL. */
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const NOMBRES_RPC = new Set([
  "routero_acceso_plan",
  "routero_mi_plan",
  "routero_soy_operador",
  "routero_operador_empresas",
  "routero_operador_planes",
  "routero_operador_cambiar",
  "routero_operador_pago",
  "routero_operador_historial",
  "routero_operador_dispositivos",
  "routero_operador_pagos",
  "routero_operador_guardar_plan",
  "routero_operador_conceder_prueba",
]);

export class Subscriptions extends L.FakeServer {
  operador: boolean;
  cambios: L.Json[] = [];
  estado = "activa";
  version = 1;
  // Online payments switch and billing flag (the Python set them lazily with getattr defaults; subclasses override them)
  pagos: boolean = false;
  facturacion: boolean = false;
  // When a cancelled Stripe subscription ends (routero_mi_plan.cancela_en, 20261203000600); null = renews normally
  cancela_en: string | null = null;
  // Why the company was denied a free trial ('cuenta' | 'ip'); null = not denied. Shown by routero_operador_empresas only while 'vencida'.
  negada: string | null = null;
  // The company's plan; "prueba" is the trial plan. A paid plan keeps its trial end date (tester, Dec 10).
  planId = "prueba";
  finPrueba: string | null = null;

  constructor(operator = true) {
    super(
      { "dueno@x.com": { clave: "clave1234", nombre: "Owner" } },
      { "dueno@x.com": [{ empresa_id: "e-1", empresa: "Example company", rol: "dueno", marca: {} }] }
    );
    this.operador = operator;
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const name = (req.url().split("/rpc/").at(-1) as string).split("?")[0];
    if (!NOMBRES_RPC.has(name)) return super.manejar(route, req);
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
    const args = JSON.parse(req.postData() || "{}");
    const d = {
      empresa_id: "e-1",
      empresa: "Example <company>",
      plan_id: this.planId,
      plan: this.planId === "prueba" ? "Trial" : "Distribution",
      estado: this.negada ? "vencida" : this.estado,
      prueba_negada: this.negada,
      solo_lectura: this.negada ? true : this.estado === "suspendida",
      version: this.version,
      modulos: [
        "inventario",
        ...(this.planId === "prueba" ? [] : ["bloquearSinExistencias"]),
        "entregas",
        "cobros",
        "impuestos",
        "pedidoMinimo",
        "preciosCliente",
        "cotizaciones",
        "impresion",
        "fotos",
        "zonas",
        "camiones",
        "reportes",
        "importar",
        "sheets",
      ],
      usuarios: 5,
      usuarios_usados: 1,
      dispositivos: 3,
      dispositivos_usados: 1,
      notas: "",
      fin_prueba: this.finPrueba,
      dias_prueba: this.finPrueba ? 0 : null,
      proximo_cobro: null,
      contacto: this.planId === "prueba" ? "support@example.com" : "Extra person USD 15/month. support@example.com",
      facturacion: this.facturacion,
      cancela_en: this.cancela_en,
    };
    let data: L.Json;
    let status = 200;
    if (name.startsWith("routero_operador_") && !this.operador) {
      data = { message: "Operator access required", code: "42501" };
      status = 403;
    } else if (name === "routero_soy_operador") data = this.operador;
    else if (name === "routero_operador_empresas") data = [d];
    else if (name === "routero_operador_planes")
      data = [
        {
          id: "prueba",
          nombre: "Trial",
          activo: true,
          version: 1,
          modulos: d.modulos,
          gracia_dias: 0,
          moneda: "USD",
        },
      ];
    else if (name === "routero_operador_cambiar") {
      this.cambios.push(args);
      this.estado = args.p_cambios.estado;
      this.version += 1;
      data = { version: this.version };
    } else if (name === "routero_operador_conceder_prueba") {
      if (!this.negada) {
        data = { message: "This company was not denied a free trial, or already had a paid plan", code: "22023" };
        status = 400;
      } else {
        this.cambios.push(args);
        this.negada = null;
        this.estado = "prueba";
        this.version += 1;
        data = { estado: "prueba", prueba_negada: null, dias_prueba: 7, solo_lectura: false };
      }
    } else if (name === "routero_operador_pago") {
      this.cambios.push(args);
      data = { id: args.p_id };
    } else if (name === "routero_operador_historial" || name === "routero_operador_dispositivos") data = [];
    else if (name === "routero_operador_pagos") {
      if (args.p_habilitado !== undefined && args.p_habilitado !== null) {
        this.cambios.push(args);
        this.pagos = args.p_habilitado;
      }
      data = { habilitado: this.pagos, actualizado_en: "2026-11-25T00:00:00Z" };
    } else if (name === "routero_operador_guardar_plan") {
      this.cambios.push(args);
      data = args.p_plan;
    } else data = d;
    return route.fulfill({
      status,
      headers: { ...L.CORS, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  }
}

export const EN = 'window.LP_IDIOMA_INICIAL="en";'; // this test runs in English (default language)

export async function run(name: string, url: string, nav: Browser): Promise<void> {
  {
    const fake = new Subscriptions();
    const { ctx, pg, errores: errors } = await L.newSession(nav, fake, EN);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan";
    });
    await expect(pg.locator("#contenido")).toContainText("support@example.com");
    // The platform operator has "Routero admin" in My session (tester, Dec 16: it showed for a driver too)
    await pg.click("#vendedor-actual");
    await expect(pg.locator(".modal").getByRole("button", { name: "Routero admin", exact: true })).toBeVisible();
    await pg.locator(".modal-pie").getByRole("button", { name: "Close", exact: true }).click();
    await expect(pg.locator(".modal")).toHaveCount(0);
    await expect(pg.locator('a[href="#/operador"]')).toBeVisible();
    await pg.click('a[href="#/operador"]');
    await expect(pg.locator("#op-results")).toContainText("Example <company>");
    // Online payments switch (off by default) and Stripe price ids on a plan
    await expect(pg.locator("#op-pay-status")).toContainText("Off");
    await pg.click("#op-pay-toggle");
    await pg.getByRole("button", { name: "Confirm change", exact: true }).click();
    await expect(pg.locator("#op-pay-status")).toContainText("On");
    assert.deepEqual(fake.cambios.at(-1), { p_habilitado: true });
    await pg.click('[data-plan="0"]');
    await pg.fill("#pl-stripe_mensual", "https://evil.example");
    await pg.getByRole("button", { name: "Confirm change", exact: true }).click();
    await expect(pg.locator(".modal-capa:not(.cerrando) .modal")).toContainText("price_");
    await pg.fill("#pl-stripe_mensual", "price_1AbC");
    await pg.fill("#pl-yearly", "99000");
    await pg.fill("#pl-extra", "1500");
    await pg.getByRole("button", { name: "Confirm change", exact: true }).click();
    await expect(pg.locator(".modal-capa:not(.cerrando) .modal")).toHaveCount(0);
    const pl = fake.cambios.at(-1).p_plan;
    assert.ok(
      pl.stripe_mensual === "price_1AbC" &&
        pl.stripe_anual === null &&
        pl.anual_centavos === 99000 &&
        pl.persona_extra_centavos === 1500,
      JSON.stringify(pl)
    );
    fake.cambios.length = 0;
    await pg.click('[data-edit="0"]');
    await pg.selectOption("#sub-status", "suspendida");
    await pg.fill("#sub-reason", "Test suspension");
    await pg.getByRole("button", { name: "Confirm change", exact: true }).click();
    await expect(pg.locator("#op-results")).toContainText("Suspended");
    assert.ok(fake.cambios.length === 1 && fake.cambios[0].p_version === 1);
    assert.ok(fake.cambios[0].p_op);
    await pg.waitForFunction(() => LP.suscripciones.soloLectura());
    assert.ok(
      await pg.evaluate(() => {
        try {
          LP.datos.registrarVenta({});
          return false;
        } catch (e) {
          return /read-only/.test((e as Error).message);
        }
      })
    );
    assert.ok(await pg.evaluate(() => !!LP.datos.exportAll()));
    await pg.evaluate(() => {
      location.hash = "#/cuenta";
    });
    await expect(pg.locator("#cu-borrar")).toBeVisible();
    await pg.setViewportSize({ width: 390, height: 844 });
    await pg.evaluate(() => {
      location.hash = "#/operador";
    });
    await expect(pg.locator("#op-results")).toContainText("Example <company>");
    assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.ok(!errors.length, JSON.stringify(errors));
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
    await ctx.close();
  }
  {
    // A paid plan in force: no trial rows, no plan price text, no "Compare plans", and no option shown as a module (tester, Dec 10)
    const fake = new Subscriptions(false);
    fake.planId = "distribucion";
    fake.finPrueba = "2026-12-06T00:02:00+00:00";
    const { ctx, pg, errores: errors } = await L.newSession(nav, fake, EN);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan";
    });
    await expect(pg.locator(".ficha-datos")).toContainText("Distribution");
    await expect(pg.locator(".ficha-datos")).not.toContainText("Trial");
    await expect(pg.locator("#contenido")).not.toContainText("Extra person");
    await expect(pg.locator("#contenido")).not.toContainText("bloquearSinExistencias");
    await expect(pg.locator("#contenido")).toContainText("routero.support@gmail.com");
    await expect(pg.locator('a[href="#/plan/billing"]')).toHaveCount(0);
    // Not the platform operator: My session has no "Routero admin" button (tester, Dec 16)
    await pg.click("#vendedor-actual");
    await expect(pg.locator(".modal").getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    await expect(pg.getByRole("button", { name: "Routero admin", exact: true })).toHaveCount(0);
    await pg.locator(".modal-pie").getByRole("button", { name: "Close", exact: true }).click();
    await expect(pg.locator(".modal")).toHaveCount(0);
    // still on the trial plan: the trial rows and "Compare plans" are there
    fake.planId = "prueba";
    await pg.click("#plan-refresh");
    await expect(pg.locator(".ficha-datos")).toContainText("Trial days remaining");
    await expect(pg.locator('a[href="#/plan/billing"]')).toHaveCount(1);
    assert.ok(!errors.length, JSON.stringify(errors));
    await ctx.close();
  }
  {
    // Operator grants a free trial to a company that was denied one: button only for denied companies, confirm dialog, RPC, refresh
    const fake = new Subscriptions();
    fake.negada = "ip";
    const { ctx, pg, errores: errors } = await L.newSession(nav, fake, EN);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/operador";
    });
    await expect(pg.locator("#op-results")).toContainText("Example <company>");
    const button = pg.getByRole("button", { name: "Grant free trial", exact: true });
    await expect(button).toHaveCount(1);
    await button.click(); // the confirm dialog: cancelling changes nothing
    await expect(pg.locator(".modal")).toContainText("7-day free trial");
    await pg.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.ok(!fake.cambios.length);
    await button.click();
    await pg.getByRole("button", { name: "Grant trial", exact: true }).click();
    await expect(pg.locator(".modal")).toHaveCount(0);
    await expect(button).toHaveCount(0); // refreshed: the company is no longer denied
    assert.deepEqual(fake.cambios, [{ p_empresa: "e-1" }]);
    assert.ok(!errors.length, JSON.stringify(errors));
    await ctx.close();
    // a company that was never denied has no button
    const normal = new Subscriptions();
    const b = await L.newSession(nav, normal, EN);
    await L.signIn(b.pg, url, "dueno@x.com", "clave1234");
    await b.pg.waitForSelector("body.listo");
    await b.pg.evaluate(() => {
      location.hash = "#/operador";
    });
    await expect(b.pg.locator("#op-results")).toContainText("Example <company>");
    await expect(b.pg.getByRole("button", { name: "Grant free trial", exact: true })).toHaveCount(0);
    await b.ctx.close();
  }
  {
    const fake = new Subscriptions(false);
    const { ctx, pg } = await L.newSession(nav, fake, EN);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/operador";
    });
    await expect(pg.locator("#op-status")).toContainText("Operator access required");
    assert.ok(!fake.cambios.length);
    await ctx.close();
    console.log(
      "✓ " + name + ": operator, owner plan, suspension, export, deletion, phone, and denied owner escalation"
    );
  }
}

if (import.meta.main) {
  const nav = await chromium.launch({
    executablePath: process.env.ROUTERO_CHROME || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    for (const which of ["index", "dist"]) {
      await run(which, "file://" + (which === "index" ? indexPath() : path.join(L.APP_ROOT, "dist/index.html")), nav);
    }
  } finally {
    await nav.close();
  }
}
