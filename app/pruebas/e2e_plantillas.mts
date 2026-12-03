/* Company creation and template wizard. Simulated Supabase, no real accounts. */
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  const tipos = [
    ["bebidas", "caja"],
    ["abarrotes", "unidad"],
    ["panaderia", "pieza"],
    ["desechables", "paquete"],
    ["generica", "unidad"],
  ];
  for (const [tipo, unidad] of tipos) {
    const falso = new L.Falso({}, {});
    const { ctx, pg, errores } = await L.nuevo(nav, falso, "window.LP_SIN_ASISTENTE=false;");
    await pg.goto(url);
    await pg.click("#lg-crear");
    await pg.fill("#lg-empresa", "Empresa " + tipo);
    await pg.fill("#lg-correo", tipo + "@x.com");
    await pg.fill("#lg-clave", "clave1234");
    await pg.click("#lg-crear-ok");
    await pg.waitForSelector("#as-tipo-" + tipo);
    assert.equal(await pg.evaluate(() => LP.datos.productos().length), 0);
    await pg.click("#as-tipo-" + tipo);
    await pg.click("#as-sig");
    await pg.waitForSelector("#as-nombre");
    assert.equal(await pg.inputValue("#as-nombre"), "Empresa " + tipo);
    await pg.click("#as-sig");
    await pg.waitForSelector("[data-modulo]");
    assert.equal(await pg.isChecked('[data-modulo="camiones"]'), tipo !== "panaderia");
    await pg.uncheck('[data-modulo="fotos"]');
    await pg.click("#as-sig");
    await pg.waitForSelector("#as-op-vacio");
    const opcion = tipo === "desechables" ? "ejemplo" : tipo === "generica" ? "csv" : "vacio";
    await pg.click("#as-op-" + opcion);
    await pg.click("#as-sig");
    await pg.waitForSelector("#as-cuerpo", { state: "detached" });
    assert.equal(await pg.evaluate(() => LP.voc("unidad")), unidad);
    assert.equal(await pg.evaluate(() => LP.datos.config().personalizacion.plantilla), tipo);
    assert.equal(await pg.evaluate(() => LP.pers.modulo("fotos")), false);
    assert.equal(await pg.evaluate(() => LP.datos.asistentePendiente()), false);
    const llamadas = falso.llamadas.filter((c) => c[1].endsWith("routero_guardar_personalizacion"));
    assert.ok(llamadas.length && llamadas.at(-1)![2].p_personalizacion.plantilla === tipo);
    if (opcion === "vacio") assert.equal(await pg.evaluate(() => LP.datos.productos().length), 0);
    if (opcion === "ejemplo") {
      assert.ok(
        await pg.evaluate(() => LP.datos.productos().length > 0 && LP.datos.productos().every((p: any) => p.demo))
      );
      assert.equal(await pg.evaluate(() => LP.datos.cola().ops.length), 0);
    }
    if (opcion === "csv") {
      assert.equal(await pg.evaluate(() => location.hash), "#/config/importar-productos");
      assert.ok(await pg.evaluate(() => LP.pers.modulo("importar")));
    }
    // Reload: template name, modules and vocabulary persist.
    await pg.reload();
    await pg.waitForSelector("body.listo");
    await pg.waitForTimeout(200);
    assert.equal(await pg.evaluate(() => LP.datos.config().personalizacion.plantilla), tipo);
    assert.equal(await pg.evaluate(() => LP.voc("unidad")), unidad);
    assert.equal(await pg.locator("#as-cuerpo").count(), 0);
    assert.ok(!errores.length, JSON.stringify(errores));
    assert.ok(!falso.externas.length, JSON.stringify(falso.externas));
    await pg.screenshot({ path: path.join(L.CAP, nombre + "-plantilla-" + tipo + ".png") });
    await ctx.close();
    console.log("✓ " + tipo + ": alta, asistente, módulos, " + opcion + ", sync y recarga");
  }
}

/** Sign-in screen with Entrar | Crear cuenta tabs; new company → wizard → Omitir = random test material. */
async function saltar(nombre: string, url: string, nav: Browser): Promise<void> {
  const falso = new L.Falso({}, {});
  const { ctx, pg, errores } = await L.nuevo(nav, falso, "window.LP_SIN_ASISTENTE=false;");
  await pg.goto(url);
  await pg.waitForSelector("#lg-tab-entrar");
  assert.ok(
    (await pg.getAttribute("#lg-tab-entrar", "aria-selected")) === "true" &&
      (await pg.isVisible("#lg-crear")) &&
      (await pg.isVisible("#lg-entrar"))
  );
  await pg.screenshot({ path: path.join(L.CAP, nombre + "-login-pestanas.png") });
  await pg.click("#lg-crear");
  await pg.waitForSelector("#lg-empresa");
  assert.equal(await pg.getAttribute("#lg-tab-crear", "aria-selected"), "true");
  await pg.click("#lg-tab-entrar");
  await pg.waitForSelector("#lg-entrar");
  await pg.click("#lg-crear");
  await pg.fill("#lg-empresa", "Prueba Salto");
  await pg.fill("#lg-correo", "salto@x.com");
  await pg.fill("#lg-clave", "clave1234");
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("#as-omitir");
  assert.ok(await pg.isVisible("#as-nota-saltar"));
  await pg.screenshot({ path: path.join(L.CAP, nombre + "-asistente-saltar.png") });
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
  const texto = (await pg.innerText("body")).toLowerCase();
  assert.ok(!texto.includes("popular") && !texto.includes("coca"));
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
  assert.ok(!errores.length, JSON.stringify(errores));
  assert.ok(!falso.externas.length, JSON.stringify(falso.externas));
  await pg.screenshot({ path: path.join(L.CAP, nombre + "-saltar-inicio.png") });
  await ctx.close();
  console.log(
    "✓ pestañas Entrar/Crear cuenta; Omitir el asistente llena la empresa con material de prueba al azar (local, marcado Prueba)"
  );
}

async function main(): Promise<void> {
  const raiz = L.RAIZ;
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(raiz, "dist/index.html") };
  const nav = await chromium.launch({
    executablePath: process.env.ROUTERO_CHROME || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
    for (const cual of cuales) {
      await correr(cual, "file://" + rutas[cual], nav);
      await saltar(cual, "file://" + rutas[cual], nav);
    }
  } finally {
    await nav.close();
  }
}

if (import.meta.main) {
  await main();
}
