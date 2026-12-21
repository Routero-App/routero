/* Deletion with Auth/Edge simulated: it neither creates nor deletes any real account. */
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

export class Fake extends L.FakeServer {
  borrados: L.Json[] = [];
  bloquear = false;

  constructor(role = "dueno") {
    super(
      { "persona@x.com": { clave: "clave1234", nombre: "Persona" } },
      { "persona@x.com": [{ empresa_id: "e-1", empresa: "Empresa", rol: role, marca: {} }] }
    );
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const url = req.url();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
    // The network may fail when signing out: the local credentials must be deleted anyway.
    if (url.includes("/auth/v1/logout"))
      return route.fulfill({
        status: 503,
        headers: { ...L.CORS, "content-type": "application/json" },
        body: '{"message":"sin red al salir"}',
      });
    if (url.includes("/rpc/routero_politica_borrado"))
      return route.fulfill({
        headers: { ...L.CORS, "content-type": "application/json" },
        body: JSON.stringify({ configurada: true, evidencia_dias: 2, fundamento: "Solo una prueba" }),
      });
    if (url.includes("/functions/v1/eliminar-cuenta")) {
      const b = JSON.parse(req.postData() || "{}");
      this.borrados.push(b);
      const h: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers())) h[k.toLowerCase()] = v;
      assert.equal(this.correo_de(h), "persona@x.com");
      return route.fulfill({
        status: this.bloquear ? 409 : 202,
        headers: { ...L.CORS, "content-type": "application/json" },
        body: JSON.stringify(
          this.bloquear
            ? { message: "Transfiera la gestion; es el ultimo gestor." }
            : { id: "00000000-0000-4000-8000-000000000001", estado: "pendiente", locales: ["e-1"] }
        ),
      });
    }
    return super.manejar(route, req);
  }
}

export async function run(name: string, url: string, nav: Browser): Promise<void> {
  {
    const fake = new Fake("vendedor");
    const { ctx, pg, errores: errors } = await L.newSession(nav, fake);
    await L.signIn(pg, url, "persona@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/cuenta";
    });
    await pg.waitForSelector("#cu-borrar");
    assert.equal(await pg.locator("#cu-empresa").count(), 0);
    await pg.click("#cu-borrar");
    await pg.fill("#cu-frase", "ELIMINAR");
    await pg.getByRole("button", { name: "Solicitar eliminación", exact: true }).click();
    await expect(pg.locator("#cu-error")).toContainText("exacta");
    assert.ok(!fake.borrados.length);
    await pg.getByRole("button", { name: "Cancelar", exact: true }).click();
    assert.ok(!fake.borrados.length);
    fake.bloquear = true;
    await pg.click("#cu-borrar");
    await pg.fill("#cu-frase", "ELIMINAR MI CUENTA");
    await pg.getByRole("button", { name: "Solicitar eliminación", exact: true }).click();
    await expect(pg.locator("#cu-error")).toContainText("ultimo gestor");
    assert.equal(await pg.evaluate(() => LP.login.sesion().usuarioId), L.uid("persona@x.com"));
    fake.bloquear = false;
    await pg.getByRole("button", { name: "Solicitar eliminación", exact: true }).click();
    await pg.waitForSelector("#lg-correo");
    assert.equal(await pg.evaluate(() => localStorage.getItem("routero-auth")), null);
    assert.equal(fake.borrados.at(-1).tipo, "cuenta");
    assert.equal(
      await pg.evaluate(async () => (await indexedDB.databases()).filter((d) => d.name === "routero-emp-e-1").length),
      0
    );
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
    assert.ok(!errors.length, JSON.stringify(errors));
    await ctx.close();
  }
  // Owner: the company action is distinct from the account one.
  {
    const fake = new Fake();
    const { ctx, pg } = await L.newSession(nav, fake);
    await L.signIn(pg, url, "persona@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/config/cuenta";
    });
    await pg.click("#cu-empresa");
    await pg.fill("#cu-frase", "ELIMINAR EMPRESA");
    await pg.getByRole("button", { name: "Solicitar eliminación", exact: true }).click();
    await pg.waitForSelector("#lg-correo");
    assert.ok(fake.borrados.at(-1).tipo === "empresa" && fake.borrados.at(-1).empresa === "e-1");
    assert.ok(!fake.externas.length);
    await ctx.close();
    console.log("✓ " + name + ": permissions, confirmation, last manager, account/company and local cleanup");
  }
}

export async function isPublic(url: string, nav: Browser): Promise<void> {
  const fake = new Fake();
  const { ctx, pg, errores: errors } = await L.newSession(nav, fake);
  await pg.goto(url);
  await pg.fill("#correo", "persona@x.com");
  await pg.fill("#clave", "clave1234");
  await pg.fill("#confirmacion", "ELIMINAR MI CUENTA");
  await pg.click("#solicitar");
  await expect(pg.locator("#resultado")).toContainText("Solicitud aceptada");
  assert.ok(fake.borrados.length === 1 && fake.borrados[0].tipo === "cuenta");
  assert.ok(!fake.externas.length);
  assert.ok(!errors.length, JSON.stringify(errors));
  await ctx.close();
  console.log("✓ public web: request without installing or accepting documents");
}

async function main(): Promise<void> {
  const nav = await chromium.launch({
    executablePath: process.env.ROUTERO_CHROME || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
    for (const cual of which) {
      await run(cual, "file://" + (cual === "index" ? indexPath() : path.join(L.APP_ROOT, "dist/index.html")), nav);
    }
    await isPublic("file://" + path.join(L.APP_ROOT, "dist/sitio/legal/eliminar-cuenta.html"), nav);
  } finally {
    await nav.close();
  }
}

if (import.meta.main) {
  await main();
}
