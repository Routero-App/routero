/* Company creation and template wizard. Simulated Supabase, no real accounts. */
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

async function run(name: string, url: string, nav: Browser): Promise<void> {
  const types = [
    ["bebidas", "caja"],
    ["abarrotes", "unidad"],
    ["panaderia", "pieza"],
    ["desechables", "paquete"],
    ["generica", "unidad"],
  ];
  for (const [type, unit] of types) {
    const fake = new L.FakeServer({}, {});
    const { ctx, pg, errores: errors } = await L.newSession(nav, fake, "window.LP_SIN_ASISTENTE=false;");
    await pg.goto(url);
    await pg.click("#lg-crear");
    await pg.fill("#lg-empresa", "Empresa " + type);
    await pg.fill("#lg-correo", type + "@x.com");
    await pg.fill("#lg-clave", "clave1234");
    await pg.click("#lg-crear-ok");
    await pg.waitForSelector("#as-tipo-" + type);
    assert.equal(await pg.evaluate(() => LP.datos.productos().length), 0);
    await pg.click("#as-tipo-" + type);
    await pg.click("#as-sig");
    await pg.waitForSelector("#as-nombre");
    assert.equal(await pg.inputValue("#as-nombre"), "Empresa " + type);
    await pg.click("#as-sig");
    await pg.waitForSelector("[data-modulo]");
    assert.equal(await pg.isChecked('[data-modulo="camiones"]'), type !== "panaderia");
    await pg.uncheck('[data-modulo="fotos"]');
    await pg.click("#as-sig");
    await pg.waitForSelector("#as-op-vacio");
    const option = type === "desechables" ? "ejemplo" : type === "generica" ? "csv" : "vacio";
    await pg.click("#as-op-" + option);
    await pg.click("#as-sig");
    await pg.waitForSelector("#as-cuerpo", { state: "detached" });
    assert.equal(await pg.evaluate(() => LP.voc("unidad")), unit);
    assert.equal(await pg.evaluate(() => LP.datos.config().personalizacion.plantilla), type);
    assert.equal(await pg.evaluate(() => LP.pers.modulo("fotos")), false);
    assert.equal(await pg.evaluate(() => LP.datos.asistentePendiente()), false);
    const calls = fake.llamadas.filter((c) => c[1].endsWith("routero_guardar_personalizacion"));
    assert.ok(calls.length && calls.at(-1)![2].p_personalizacion.plantilla === type);
    if (option === "vacio") assert.equal(await pg.evaluate(() => LP.datos.productos().length), 0);
    if (option === "ejemplo") {
      assert.ok(
        await pg.evaluate(() => LP.datos.productos().length > 0 && LP.datos.productos().every((p: any) => p.demo))
      );
      assert.equal(await pg.evaluate(() => LP.datos.cola().ops.length), 0);
    }
    if (option === "csv") {
      assert.equal(await pg.evaluate(() => location.hash), "#/config/importar-productos");
      assert.ok(await pg.evaluate(() => LP.pers.modulo("importar")));
    }
    // Reload: template name, modules and vocabulary persist.
    await pg.reload();
    await pg.waitForSelector("body.listo");
    await pg.waitForTimeout(200);
    assert.equal(await pg.evaluate(() => LP.datos.config().personalizacion.plantilla), type);
    assert.equal(await pg.evaluate(() => LP.voc("unidad")), unit);
    assert.equal(await pg.locator("#as-cuerpo").count(), 0);
    assert.ok(!errors.length, JSON.stringify(errors));
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
    await pg.screenshot({ path: path.join(L.CAP, name + "-plantilla-" + type + ".png") });
    await ctx.close();
    console.log("✓ " + type + ": create, wizard, modules, " + option + ", sync and reload");
  }
}

/** Sign-in screen (no tabs: "Create an account" at the foot); new company → wizard → Omitir = random test material. */
async function skip(name: string, url: string, nav: Browser): Promise<void> {
  const fake = new L.FakeServer({}, {});
  const { ctx, pg, errores: errors } = await L.newSession(nav, fake, "window.LP_SIN_ASISTENTE=false;");
  await pg.goto(url);
  await pg.waitForSelector("#lg-entrar");
  assert.equal(await pg.locator(".login [role=tablist]").count(), 0, "the sign-in screen has no tabs");
  assert.ok((await pg.isVisible("#lg-crear")) && (await pg.isVisible(".login-pie #lg-crear")));
  await pg.screenshot({ path: path.join(L.CAP, name + "-login.png") });
  await pg.click("#lg-crear");
  await pg.waitForSelector("#lg-empresa");
  await pg.click("#lg-volver");
  await pg.waitForSelector("#lg-entrar");
  await pg.click("#lg-crear");
  await pg.fill("#lg-empresa", "Prueba Salto");
  await pg.fill("#lg-correo", "salto@x.com");
  await pg.fill("#lg-clave", "clave1234");
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("#as-omitir");
  assert.ok(await pg.isVisible("#as-nota-saltar"));
  await pg.screenshot({ path: path.join(L.CAP, name + "-asistente-saltar.png") });
  await pg.click("#as-omitir");
  await pg.waitForSelector("#as-cuerpo", { state: "detached" });
  await pg.waitForFunction(() => LP.datos.hayDemo());
  const n: number = await pg.evaluate(() => LP.datos.productos().length);
  assert.ok(6 <= n && n <= 8, String(n));
  assert.ok(
    await pg.evaluate(
      () =>
        LP.datos.productos().every((p: any) => p.demo) &&
        LP.datos
          .clientes()
          .filter((c: any) => c.id !== "CL-0000")
          .every((c: any) => c.demo)
    )
  );
  assert.equal(await pg.evaluate(() => LP.datos.cola().ops.length), 0);
  assert.equal(await pg.evaluate(() => LP.datos.config().marca.nombre), "Prueba Salto");
  const text = (await pg.innerText("body")).toLowerCase();
  assert.ok(!text.includes("popular") && !text.includes("coca"));
  await pg.reload();
  await pg.waitForSelector("body.listo");
  await pg.waitForTimeout(200);
  assert.equal(
    await pg.locator("#as-cuerpo").count(),
    0,
    "the wizard does not come back: the server knows the company was set up"
  );
  // the sample data lived only in the previous page's memory (nothing is kept on the device; the server never receives it)
  assert.equal(await pg.evaluate(() => LP.datos.hayDemo()), false);
  assert.ok(!errors.length, JSON.stringify(errors));
  assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
  await pg.screenshot({ path: path.join(L.CAP, name + "-saltar-inicio.png") });
  await ctx.close();
  console.log(
    "✓ Sign in/Create account tabs; Skip the wizard fills the company with random test material (local, flagged Test)"
  );
}

async function main(): Promise<void> {
  const root = L.APP_ROOT;
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(root, "dist/index.html") };
  const nav = await chromium.launch({
    executablePath: process.env.ROUTERO_CHROME || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
    for (const cual of which) {
      await run(cual, "file://" + routes[cual], nav);
      await skip(cual, "file://" + routes[cual], nav);
    }
  } finally {
    await nav.close();
  }
}

if (import.meta.main) {
  await main();
}
