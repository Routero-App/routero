/*
  tests/e2e_guest.mts — trying Routero without an account and keeping the work afterwards (js/15-guest.js), with the fake Supabase of
  tests/e2e_login.mts asking to confirm the email. Usage: node tests/e2e_guest.mts
*/
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import { FakeServer, newSession } from "./e2e_login.mts";

declare const LP: any; // page global of the app

const INIT = "window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = 'en'; window.LP_SIN_GUIA = true;";
const URL_APP = "file://" + indexPath();
const errors: string[] = [];
let steps = 0;
function step(t: string): void {
  steps += 1;
  console.log(`  ${String(steps).padStart(2)}. ${t}`);
}
const writes = (fake: FakeServer) => fake.llamadas.filter((c) => c[1].includes("/rest/") || c[1].includes("/auth/"));

async function guest(nav: Browser, fake: FakeServer): Promise<{ pg: Page; close: () => Promise<void> }> {
  const s = await newSession(nav, fake, INIT);
  await s.pg.goto(URL_APP + "?probar=1");
  await s.pg.waitForSelector("body.listo");
  return {
    pg: s.pg,
    close: async () => {
      errors.push(...s.errores);
      await s.ctx.close();
    },
  };
}
async function nameCompany(pg: Page, name: string): Promise<void> {
  await pg.click("#prueba-nombre");
  await pg.fill("#prueba-nombre-campo", name);
  await pg.getByRole("button", { name: "Put it on the receipt" }).click();
  await expect(pg.locator("#prueba-nombre")).toHaveText("Change company name");
}
/** What a person would do in Catalog, Customers and the Point of Sale, with the same functions those screens call. */
async function ownWork(pg: Page): Promise<void> {
  await pg.evaluate(() => {
    const D = LP.datos;
    const cfg = D.config();
    cfg.impuestos = { ...cfg.impuestos, ivaActivo: true, ivaPct: 6 };
    D.guardarConfig(cfg);
    const p = D.guardarProducto({
      nombre: "Limonada de la casa",
      categoria: "General",
      activo: true,
      notas: "",
      variantes: [
        {
          presentacion: "Caja 12",
          empaque: "Caja",
          unidades: 12,
          precio: 1500,
          existencias: 0,
          minimo: 0,
          activo: true,
        },
      ],
    });
    D.recibirMercancia([{ varianteId: p.variantes[0].id, cajas: 10 }], "");
    const c = D.guardarCliente({ nombre: "Tienda Esquina", estadoCliente: "Activo", preciosEspeciales: {}, zona: "" });
    const v = p.variantes[0];
    const line = (n: number) => ({
      productoId: p.id,
      varianteId: v.id,
      descripcion: "Limonada de la casa",
      cajas: n,
      precio: 1500,
    });
    const sale = D.registrarVenta({ clienteId: c.id, lineas: [line(2)] }).venta;
    D.registrarPago({
      clienteId: c.id,
      monto: 1000,
      metodo: "Efectivo",
      aplicaciones: [{ ventaId: sale.id, ticket: sale.ticket, monto: 1000 }],
    });
    const paid = D.registrarVenta({ clienteId: c.id, lineas: [line(1)] }).venta;
    D.registrarPago({
      clienteId: c.id,
      monto: paid.total,
      metodo: "Efectivo",
      aplicaciones: [{ ventaId: paid.id, ticket: paid.ticket, monto: paid.total }],
    });
    // and one receipt with a sample product, for the same customer: it can be tried, it is never real
    const sample = D.productos().find((x: any) => x.demo);
    const sv = sample.variantes[0];
    D.registrarVenta({
      clienteId: c.id,
      lineas: [{ productoId: sample.id, varianteId: sv.id, descripcion: sample.nombre, cajas: 1, precio: sv.precio }],
    });
  });
}
/** The email link, opened in its own tab like a mail program does: confirms the mailbox and chooses the password there. */
async function openLinkAndChoose(nav: Browser, fake: FakeServer, email: string, password: string): Promise<void> {
  const { ctx, pg, errores } = await newSession(nav, fake, INIT);
  fake.sin_confirmar.delete(email);
  const s = fake.sesion(email);
  await pg.goto(
    `${URL_APP}#access_token=${s.access_token}&refresh_token=r1&expires_in=3600&expires_at=${Math.floor(Date.now() / 1000) + 3600}&token_type=bearer&type=signup`
  );
  await expect(pg.locator(".login-titulo")).toHaveText("Choose your password");
  await pg.fill("#lg-k1", password);
  await pg.fill("#lg-k2", password);
  await pg.click("#lg-guardar");
  await pg.waitForSelector("#lg-empresa");
  errors.push(...errores.filter((e) => !/refresh/i.test(e)));
  await ctx.close();
}
const summary = (pg: Page) =>
  pg.evaluate(() => {
    const D = LP.datos;
    const p = D.productos()[0];
    return {
      company: D.config().marca.nombre,
      customers: D.clientes()
        .filter((c: any) => c.id !== "CL-0000")
        .map((c: any) => c.nombre),
      products: D.productos().map((x: any) => x.nombre),
      stock: p && p.variantes[0].existencias,
      sales: D.ventas().map((v: any) => [v.total, D.saldoVenta(v), !!v.demo]),
      demo: D.hayDemo(),
    };
  });

async function main(): Promise<void> {
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });

  // ---- 1) a receipt without an account ----
  const fake = new FakeServer({}, {}, true);
  const { pg, close } = await guest(nav, fake);
  await expect(pg.locator("#barra-prueba")).toContainText("nothing is saved when you close this tab");
  assert.equal(await pg.evaluate(() => location.hash), "#/pos");
  assert.equal(await pg.locator("#login").count(), 0);
  step("?probar=1 opens the Point of Sale at once, says it is a trial and asks for nothing");

  await nameCompany(pg, "Bebidas Rivera");
  await pg.locator("#pos-resultados [data-p], #pos-resultados [data-v]").first().click();
  await pg.locator("#capa-modales .btn-primario").last().click();
  await expect(pg.locator("#pos-cobrar, [data-a=cobrar]").first()).toBeVisible();
  step("Their company name goes on the receipt and a sample product goes in the ticket");
  assert.equal(writes(fake).length, 0, JSON.stringify(writes(fake).slice(0, 3)));
  assert.equal(
    await pg.evaluate(() => Object.keys(localStorage).filter((k) => /venta|cliente|prueba/i.test(k)).length),
    0
  );
  step("Nothing was sent to the server or written on the device");

  await ownWork(pg);
  // ---- 2) saving it: sign-up over the trial, with a way back ----
  await pg.click("#prueba-guardar");
  await expect(pg.locator(".login-titulo")).toHaveText("Save my work");
  assert.equal(await pg.evaluate(() => document.getElementById("app")!.inert), true, "the app behind is out of reach");
  await pg.click("#lg-seguir");
  assert.equal(await pg.locator("#login").count(), 0);
  await expect(pg.locator("#prueba-guardar")).toBeFocused();
  assert.equal(await pg.evaluate(() => LP.datos.ventas().filter((v: any) => !v.demo).length), 2);
  step("Save my work opens sign-up; Keep trying goes back to the same work, with the focus where it was");

  await pg.click("#prueba-guardar");
  await pg.fill("#lg-correo", "rivera@x.com");
  const boxes = pg.locator("#login .legal-casillas input[type=checkbox]");
  for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
  await pg.click("#lg-crear-ok");
  await expect(pg.locator("#login")).toContainText("your work stays here while this tab is open");
  assert.ok(
    !fake.llamadas.some((c) => JSON.stringify(c).includes("Tienda Esquina")),
    "the work does not travel with the email"
  );
  await openLinkAndChoose(nav, fake, "rivera@x.com", "limonada fria con hielo");
  await pg.click("#lg-volver");
  await expect(pg.locator("#lg-correo")).toHaveValue("rivera@x.com");
  await pg.fill("#lg-clave", "limonada fria con hielo");
  await pg.click("#lg-entrar");
  await expect(pg.locator("#lg-empresa")).toHaveValue("Bebidas Rivera");
  await pg.click("#lg-crear-ok");
  await expect(pg.locator("#toasts, .toast").first()).toContainText("customers: 1, products: 1, sales: 2");
  step(
    "The link, in another tab, chooses the password; back here, signing in creates the company with the name already written"
  );

  const s = await summary(pg);
  assert.deepEqual(
    { ...s, sales: s.sales },
    {
      company: "Bebidas Rivera",
      customers: ["Tienda Esquina"],
      products: ["Limonada de la casa"],
      stock: 7,
      sales: [
        [3180, 2180, false],
        [1590, 0, false],
      ],
      demo: false,
    },
    JSON.stringify(s)
  );
  assert.equal(await pg.locator("#barra-prueba").count(), 0);
  assert.equal(await pg.locator("#btn-salir").count(), 1, "the account's menu is there");
  assert.equal(await pg.evaluate(() => location.search), "", "a reload does not start another trial");
  assert.ok(
    await pg.evaluate(() => LP.datos.productos().every((p: any) => /^[0-9a-f-]{36}$/.test(p.id))),
    "new identifiers"
  );
  step("Their customer, product, stock, taxed sales and payments are in the company; the sample ones stayed behind");
  await close();

  // ---- 3) the email of an account that already exists ----
  for (const answer of ["Leave it out", "Add it"]) {
    const owner = { "duena@x.com": { clave: "clave de la duena", nombre: "Duena" } };
    const f = new FakeServer(
      owner,
      {
        "duena@x.com": [
          { empresa_id: "e-1", empresa: "Empresa Viva", rol: "dueno", marca: { nombre: "Empresa Viva" } },
        ],
      },
      true
    );
    const g = await guest(nav, f);
    await ownWork(g.pg);
    await g.pg.click("#prueba-guardar");
    await g.pg.fill("#lg-correo", "duena@x.com");
    const b = g.pg.locator("#login .legal-casillas input[type=checkbox]");
    for (let i = 0; i < (await b.count()); i++) await b.nth(i).check();
    await g.pg.click("#lg-crear-ok");
    await expect(g.pg.locator("#lg-error")).toContainText("already exists");
    assert.ok(!f.llamadas.some((c) => c[1].includes("/rest/")), "nothing was read or written in that account");
    step("Typing the email of an existing account joins nothing: it asks to sign in");

    // the reset link opens in another tab of the same browser, which tells every tab: the trial stays where it was
    const s = f.sesion("duena@x.com");
    const other = await g.pg.context().newPage();
    await other.goto(
      `${URL_APP}#access_token=${s.access_token}&refresh_token=r1&expires_in=3600&expires_at=${Math.floor(Date.now() / 1000) + 3600}&token_type=bearer&type=recovery`
    );
    await expect(other.locator("#lg-k1")).toBeVisible();
    await g.pg.waitForTimeout(300);
    assert.equal(await g.pg.locator("#lg-k1").count(), 0, "the other tab's password screen does not cover the trial");
    assert.equal(await g.pg.evaluate(() => LP.invitado.activo()), true);
    await other.close();
    step("Resetting the password in another tab leaves the trial alone");

    await g.pg.click("#lg-volver");
    await g.pg.fill("#lg-correo", "duena@x.com");
    await g.pg.fill("#lg-clave", "clave de la duena");
    await g.pg.evaluate(() => {
      // this company already has a customer when it opens
      const open = LP.syncEntidad.abrir;
      LP.syncEntidad.abrir = () =>
        open().then(() => LP.datos.guardarCliente({ nombre: "Cliente de siempre", preciosEspeciales: {} }));
    });
    await g.pg.click("#lg-entrar");
    const ask = g.pg.locator('[role="dialog"]', { hasText: "Empresa Viva already has data" });
    await ask.getByRole("button", { name: answer }).click();
    const after = await summary(g.pg);
    if (answer === "Leave it out") {
      assert.deepEqual([after.customers, after.products, after.sales], [["Cliente de siempre"], [], []]);
      step("After signing in, a company that already has data asks before adding anything, and No leaves it as it was");
    } else {
      // this company charges no tax: the totals are its own and the payment covers only what is owed
      assert.deepEqual(after.customers, ["Cliente de siempre", "Tienda Esquina"]);
      assert.deepEqual(after.sales, [
        [3000, 2000, false],
        [1500, 0, false],
      ]);
      assert.equal(after.stock, 7);
      await expect(g.pg.locator("#toasts, .toast").filter({ hasText: "has its own taxes" }).first()).toBeVisible();
      step("Yes adds it with that company's taxes, and says that some totals changed");
    }
    await g.close();
  }

  // ---- 4) phone ----
  {
    const f = new FakeServer({}, {}, true);
    const g = await guest(nav, f);
    await g.pg.setViewportSize({ width: 360, height: 740 });
    assert.ok(await g.pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await g.pg.evaluate(() => LP.i18n.cambiar("es"));
    assert.equal(await g.pg.evaluate(() => LP.invitado.empresa()), "", "the sample name is not theirs in any language");
    const small = await g.pg
      .locator("#barra-prueba button")
      .evaluateAll((l) => l.filter((b) => b.getBoundingClientRect().height < 40).length);
    assert.equal(small, 0, "buttons big enough to tap");
    if (process.env.CAPTURA) await g.pg.screenshot({ path: process.env.CAPTURA + "/guest-phone.png" });
    step("Phone 360 px: the bar fits and its buttons can be tapped");
    await g.close();
  }

  assert.deepEqual(errors, []);
  await nav.close();
  console.log("  OK");
}
main().catch((e) => {
  console.error("  FAIL:", e);
  process.exit(1);
});
