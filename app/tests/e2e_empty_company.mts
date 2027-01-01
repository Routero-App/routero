/*
  tests/e2e_empty_company.mts — New empty company, per-company data and demo material (Playwright + Chrome).
  Like e2e_login: ALL calls to Supabase are intercepted with a fake server (accounts are never created in a real Supabase nor is the pilot's touched).
  Usage: node tests/e2e_empty_company.mts [index|dist]
  Cases: create company → Home, Catalog and Customers empty with its name · "Load demo material" → appears labelled "Prueba" and does NOT go to the server ·
         "Delete demo material" → empty again and the real data survives · sign out and create another company on the same device → nothing from the first ·
         back to the first → keeps its own · the pilot's database is never opened.
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { APP_ROOT: ROOT, CAP } = L;
const SERVER =
  /routero_(aplicar|venta_confirmar|abono_registrar|inventario_registrar|variante_guardar|ruta_guardar|camion_guardar|venta_anular)$/;

function sent(fake: L.FakeServer): L.Call[] {
  return fake.llamadas.filter((c) => SERVER.test(c[1]));
}

async function create_company(pg: Page, url: string, company: string, email: string): Promise<void> {
  await pg.goto(url);
  await pg.waitForSelector("#lg-crear");
  // regression: the screen's deferred initial focus must not steal focus from a field already being typed in
  await pg.focus("#lg-clave");
  await pg.waitForTimeout(120);
  assert.equal(await pg.evaluate(() => document.activeElement!.id), "lg-clave");
  await pg.click("#lg-crear");
  await L.createAccount(pg, email, "clave1234", company);
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
}

async function enter_and_wait(pg: Page, url: string, email: string): Promise<void> {
  await L.signIn(pg, url, email, "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
}

async function go(pg: Page, route: string, selector: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = r;
  }, route);
  await pg.waitForSelector(selector);
}

async function customer_rows(pg: Page): Promise<(string | null)[]> {
  await go(pg, "#/clientes", "#c-tabla");
  return pg.evaluate(() =>
    [...document.querySelectorAll("#c-tabla tr[data-id]")].map((r) => r.querySelector(".nombre-fila")!.textContent)
  );
}

async function catalog_text(pg: Page): Promise<string> {
  await go(pg, "#/catalogo", "#li-res");
  await pg.waitForTimeout(250);
  return pg.innerText("#contenido");
}

/** nothing on the device: no IndexedDB databases and nothing in localStorage, ever */
const ON_DISK = async () => ({
  bases: (await indexedDB.databases()).map((d) => d.name as string),
  local: localStorage.length,
});

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const fake = new L.FakeServer({}, {});
  const { ctx, pg, errores: errors } = await L.newSession(nav, fake);

  // ---- 1) new company: empty and with its name ----
  await create_company(pg, url, "Panadería Luna", "luna@x.com");
  assert.ok(
    (await pg.evaluate(() => LP.datos.config().marca.nombre)) === "Panadería Luna" &&
      (await pg.evaluate(() => LP.datos.config().empresa.nombre)) === "Panadería Luna"
  );
  assert.ok(
    (await pg.innerText(".marca-nombre")).toLowerCase().includes("luna") &&
      !(await pg.innerText("body")).toLowerCase().includes("popular")
  );
  assert.ok(
    (await pg.evaluate(() => LP.datos.productos().length)) === 0 &&
      (await pg.evaluate(() => LP.datos.ventas().length)) === 0
  );
  assert.deepEqual(await pg.evaluate(() => LP.datos.clientes().map((c: any) => c.id)), ["CL-0000"]);
  const cfg = await pg.evaluate(() => LP.datos.config());
  assert.ok(
    JSON.stringify(cfg["camiones"]) === "[]" &&
      JSON.stringify(cfg["zonas"]) === "[]" &&
      cfg["pedidoMinimoCajas"] === 0 &&
      cfg["empresa"]["avisoLegal"] === "" &&
      cfg["empresa"]["telefono"] === "",
    JSON.stringify(cfg)
  );
  await go(pg, "#/inicio", "#mp-vacia");
  await expect(pg.locator("#mp-vacia")).toContainText("Su empresa está vacía");
  await expect(pg.locator("#mp-vacia [data-mp=cargar]")).toHaveText("Cargar material de prueba");
  await pg.screenshot({ path: path.join(CAP, `${name}-vacia-inicio.png`) });
  assert.ok(
    (await catalog_text(pg)).includes("No hay productos") ||
      (await pg.locator("#li-res .renglon-var, #li-res .fila-lista").count()) === 0
  );
  assert.deepEqual(await customer_rows(pg), ["Público en general"]);
  assert.ok((await pg.evaluate(() => LP.datos.cola().ops.length)) === 0 && !sent(fake).length);
  step(
    "Create my company: its own name, empty Home/Catalog/Customers (only the general public), neutral settings, nothing for the server"
  );

  // ---- 2) demo material: appears labelled and does not go out ----
  await go(pg, "#/inicio", "#mp-vacia");
  await pg.click("#mp-vacia [data-mp=cargar]");
  await pg.waitForSelector("#mp-aviso");
  await expect(pg.locator("#mp-aviso")).toContainText("material de prueba");
  assert.equal(await pg.locator("#mp-vacia").count(), 0);
  const cat = await catalog_text(pg);
  assert.ok(cat.split("Prueba").length - 1 >= 6 && !cat.includes("Coca"), cat.slice(0, 300));
  const names = await customer_rows(pg);
  assert.ok(
    names.length >= 6 && names.length <= 8 && names.filter((x) => x === "Público en general").length === 1,
    JSON.stringify(names)
  );
  assert.ok(
    (await pg.evaluate(() => document.querySelectorAll("#c-tabla .insignia").length)) >= 5 &&
      (await pg.innerText("#c-tabla")).includes("Prueba")
  );
  await go(pg, "#/ventas", "#contenido");
  await pg.waitForTimeout(300);
  const v = await pg.innerText("#contenido");
  assert.ok(v.includes("#90001") && v.includes("Prueba"), v.slice(0, 300));
  await pg.screenshot({ path: path.join(CAP, `${name}-vacia-ventas-prueba.png`) });
  assert.ok(
    (await pg.evaluate(() => LP.datos.cola().ops.length)) === 0 && !sent(fake).length,
    JSON.stringify(sent(fake))
  );
  assert.equal(
    await pg.evaluate(
      () =>
        LP.datos.ventas().every((v: any) => v.demo && v.ticket >= 90001) && LP.datos.config().numeracion.proximoTicket
    ),
    1001
  );
  step(
    "Load test material: 6-8 products and 5-7 random made-up businesses, sales and payments marked Test; 0 operations and 0 write calls to the server; doesn't use the numbering"
  );
  // Settings also offers it
  await go(pg, "#/config/demo", "#sec-demo [data-a]");
  await expect(pg.locator("#sec-demo [data-a=borrar]")).toBeEnabled();
  await expect(pg.locator("#sec-demo [data-a=cargar]")).toBeDisabled();
  step("Settings → Test material: Load is disabled and Delete available");

  // ---- 3) delete: empty again; the real data survives ----
  await pg.click("#sec-demo [data-a=borrar]");
  await pg.locator(".modal .modal-pie button", { hasText: "Borrar material de prueba" }).click();
  await pg.waitForFunction(() => !LP.datos.hayDemo());
  assert.deepEqual(
    await pg.evaluate(() => [
      LP.datos.productos().length,
      LP.datos.ventas().length,
      LP.datos.pagos().length,
      LP.datos.movimientos().length,
      LP.datos.clientes().length,
    ]),
    [0, 0, 0, 0, 1]
  );
  await go(pg, "#/inicio", "#mp-vacia");
  step("Delete test material: everything goes back to empty (products, customers, sales, payments and inventory)");
  await pg.evaluate(
    () => LP.datos.guardarCliente({ nombre: "Cliente Real", direccion: "Calle 1 #2", telefono: "215-555-0100" }).id
  );
  await pg.waitForFunction(() => LP.syncEntidad.cuentas().pendientes === 0, undefined, { timeout: 8000 });
  assert.ok(
    fake.llamadas.some(
      (c) => c[1].endsWith("routero_aplicar") && (c[2]["p_cambios"] ?? {})["nombre"] === "Cliente Real"
    )
  );
  await go(pg, "#/config/demo", "#sec-demo [data-a=cargar]");
  await pg.click("#sec-demo [data-a=cargar]");
  await pg.waitForFunction(() => LP.datos.hayDemo());
  const before = sent(fake).length;
  await go(pg, "#/inicio", "#mp-aviso");
  await pg.click("#mp-aviso [data-mp=borrar]");
  await pg.locator(".modal .modal-pie button", { hasText: "Borrar material de prueba" }).click();
  await pg.waitForFunction(() => !LP.datos.hayDemo());
  assert.ok(
    JSON.stringify(await customer_rows(pg)) === JSON.stringify(["Público en general", "Cliente Real"]) &&
      sent(fake).length === before
  );
  step(
    "The real things created before survive loading and deleting the test material (which sends nothing to the server)"
  );

  // the trial is over (read-only company): test data never reaches the server, so its button still works
  await pg.evaluate(() => {
    LP.suscripciones.recibir({ solo_lectura: true, estado: "vencida", plan_id: "prueba" });
    LP.ui.ir("#/config/demo");
  });
  await pg.waitForSelector("#sec-demo [data-a=cargar]");
  assert.equal(await pg.evaluate(() => LP.suscripciones.soloLectura()), true);
  await pg.click("#sec-demo [data-a=cargar]");
  await pg.waitForFunction(() => LP.datos.hayDemo() && LP.datos.ventas().length === 6);
  await pg.click("#sec-demo [data-a=borrar]");
  await pg.locator(".modal .modal-pie button", { hasText: "Borrar material de prueba" }).click();
  await pg.waitForFunction(() => !LP.datos.hayDemo());
  assert.equal(sent(fake).length, before);
  await pg.evaluate(() => LP.suscripciones.recibir({ solo_lectura: false, estado: "activa" }));
  step("With the trial over (read-only), test data still loads and deletes, and nothing goes to the server");
  assert.deepEqual(await pg.evaluate(ON_DISK), { bases: [], local: 0 }, "nothing is written to the device");

  // ---- 4) another company on the same device ----
  await pg.click("#btn-salir");
  await pg.waitForSelector("#lg-correo");
  assert.equal(
    await pg.evaluate(() => sessionStorage.length + localStorage.length),
    0,
    "sign-out leaves the tab empty"
  );
  await create_company(pg, url, "Ferretería Dos", "dos@x.com");
  assert.equal(await pg.evaluate(() => LP.datos.config().marca.nombre), "Ferretería Dos");
  assert.ok(
    JSON.stringify(await customer_rows(pg)) === JSON.stringify(["Público en general"]) &&
      (await pg.evaluate(() => LP.datos.productos().length)) === 0
  );
  assert.ok(
    !(await pg.innerText("body")).includes("Panadería") && !(await pg.innerText("body")).includes("Cliente Real")
  );
  await go(pg, "#/inicio", "#mp-vacia");
  assert.ok(!(await pg.innerText("body")).includes("Este dispositivo guarda datos de otra empresa"));
  await pg.screenshot({ path: path.join(CAP, `${name}-vacia-segunda.png`) });
  assert.deepEqual(await pg.evaluate(ON_DISK), { bases: [], local: 0 });
  step(
    "Sign out and create another company on the same device: empty, with its name, nothing from the first one (and nothing on the device)"
  );

  // ---- 5) back to the first ----
  await pg.click("#btn-salir");
  await pg.waitForSelector("#lg-correo");
  await enter_and_wait(pg, url, "luna@x.com");
  assert.equal(await pg.evaluate(() => LP.datos.config().marca.nombre), "Panadería Luna");
  assert.deepEqual(await customer_rows(pg), ["Público en general", "Cliente Real"]);
  step("Back to the first company: its own data (Cliente Real) comes back from the server and nothing from the second");
  assert.ok(!fake.externas.length, JSON.stringify(fake.externas.slice(0, 5)));
  assert.ok(!errors.length, `Errores de consola: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 requests to other servers and 0 console errors");
  await ctx.close();
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`
== empty company: ${routes[c]} ==`);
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
