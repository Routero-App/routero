/*
  pruebas/e2e_empresa_vacia.mts — New empty company, per-company data and demo material (Playwright + Chrome).
  Like e2e_login: ALL calls to Supabase are intercepted with a fake server (accounts are never created in a real Supabase nor is the pilot's touched).
  Usage: node pruebas/e2e_empresa_vacia.mts [index|dist]
  Cases: create company → Home, Catalog and Customers empty with its name · "Load demo material" → appears labelled "Prueba" and does NOT go to the server ·
         "Delete demo material" → empty again and the real data survives · sign out and create another company on the same device → nothing from the first ·
         back to the first → keeps its own · the pilot's database is never opened.
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { RAIZ, CAP } = L;
const SERVIDOR =
  /routero_(aplicar|venta_confirmar|abono_registrar|inventario_registrar|variante_guardar|ruta_guardar|camion_guardar|venta_anular)$/;

function enviadas(falso: L.Falso): L.Llamada[] {
  return falso.llamadas.filter((c) => SERVIDOR.test(c[1]));
}

async function crear_empresa(pg: Page, url: string, empresa: string, correo: string): Promise<void> {
  await pg.goto(url);
  await pg.waitForSelector("#lg-crear");
  await pg.click("#lg-crear");
  await pg.waitForSelector("#lg-empresa");
  // regression: the screen's deferred initial focus must not steal focus from a field already being typed in
  await pg.focus("#lg-clave");
  await pg.waitForTimeout(120);
  assert.equal(await pg.evaluate(() => document.activeElement!.id), "lg-clave");
  await pg.fill("#lg-empresa", empresa);
  await pg.fill("#lg-correo", correo);
  await pg.fill("#lg-clave", "clave1234");
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
}

async function entrar_y_esperar(pg: Page, url: string, correo: string): Promise<void> {
  await L.entrar(pg, url, correo, "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
}

async function ir(pg: Page, ruta: string, selector: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = r;
  }, ruta);
  await pg.waitForSelector(selector);
}

async function filas_clientes(pg: Page): Promise<(string | null)[]> {
  await ir(pg, "#/clientes", "#c-tabla");
  return pg.evaluate(() =>
    [...document.querySelectorAll("#c-tabla tr[data-id]")].map((r) => r.querySelector(".nombre-fila")!.textContent)
  );
}

async function texto_catalogo(pg: Page): Promise<string> {
  await ir(pg, "#/catalogo", "#li-res");
  await pg.waitForTimeout(250);
  return pg.innerText("#contenido");
}

const NOMBRES_BASES = async () => (await indexedDB.databases()).map((d) => d.name as string);

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const falso = new L.Falso({}, {});
  const { ctx, pg, errores } = await L.nuevo(nav, falso);

  // ---- 1) new company: empty and with its name ----
  await crear_empresa(pg, url, "Panadería Luna", "luna@x.com");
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
  await ir(pg, "#/inicio", "#mp-vacia");
  await expect(pg.locator("#mp-vacia")).toContainText("Su empresa está vacía");
  await expect(pg.locator("#mp-vacia [data-mp=cargar]")).toHaveText("Cargar material de prueba");
  await pg.screenshot({ path: path.join(CAP, `${nombre}-vacia-inicio.png`) });
  assert.ok(
    (await texto_catalogo(pg)).includes("No hay productos") ||
      (await pg.locator("#li-res .renglon-var, #li-res .fila-lista").count()) === 0
  );
  assert.deepEqual(await filas_clientes(pg), ["Público en general"]);
  assert.ok((await pg.evaluate(() => LP.datos.cola().ops.length)) === 0 && !enviadas(falso).length);
  paso(
    "Crear mi empresa: nombre propio, Inicio/Catálogo/Clientes vacíos (solo Público en general), configuración neutra, nada para el servidor"
  );

  // ---- 2) demo material: appears labelled and does not go out ----
  await ir(pg, "#/inicio", "#mp-vacia");
  await pg.click("#mp-vacia [data-mp=cargar]");
  await pg.waitForSelector("#mp-aviso");
  await expect(pg.locator("#mp-aviso")).toContainText("material de prueba");
  assert.equal(await pg.locator("#mp-vacia").count(), 0);
  const cat = await texto_catalogo(pg);
  assert.ok(cat.split("Prueba").length - 1 >= 6 && !cat.includes("Coca"), cat.slice(0, 300));
  const nombres = await filas_clientes(pg);
  assert.ok(
    nombres.length >= 6 && nombres.length <= 8 && nombres.filter((x) => x === "Público en general").length === 1,
    JSON.stringify(nombres)
  );
  assert.ok(
    (await pg.evaluate(() => document.querySelectorAll("#c-tabla .insignia").length)) >= 5 &&
      (await pg.innerText("#c-tabla")).includes("Prueba")
  );
  await ir(pg, "#/ventas", "#contenido");
  await pg.waitForTimeout(300);
  const v = await pg.innerText("#contenido");
  assert.ok(v.includes("#90001") && v.includes("Prueba"), v.slice(0, 300));
  await pg.screenshot({ path: path.join(CAP, `${nombre}-vacia-ventas-prueba.png`) });
  assert.ok(
    (await pg.evaluate(() => LP.datos.cola().ops.length)) === 0 && !enviadas(falso).length,
    JSON.stringify(enviadas(falso))
  );
  assert.equal(
    await pg.evaluate(
      () =>
        LP.datos.ventas().every((v: any) => v.demo && v.ticket >= 90001) && LP.datos.config().numeracion.proximoTicket
    ),
    1001
  );
  paso(
    "Cargar material de prueba: 6-8 productos y 5-7 negocios inventados al azar, ventas y cobros marcados Prueba; 0 operaciones y 0 llamadas de escritura al servidor; no usa la numeración"
  );
  // Settings also offers it
  await ir(pg, "#/config/demo", "#sec-demo [data-a]");
  await expect(pg.locator("#sec-demo [data-a=borrar]")).toBeEnabled();
  await expect(pg.locator("#sec-demo [data-a=cargar]")).toBeDisabled();
  paso("Configuración → Material de prueba: Cargar queda deshabilitado y Borrar disponible");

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
  await ir(pg, "#/inicio", "#mp-vacia");
  paso("Borrar material de prueba: todo vuelve a vacío (productos, clientes, ventas, cobros e inventario)");
  await pg.evaluate(
    () => LP.datos.guardarCliente({ nombre: "Cliente Real", direccion: "Calle 1 #2", telefono: "215-555-0100" }).id
  );
  await pg.waitForFunction(() => LP.syncEntidad.cuentas().pendientes === 0, undefined, { timeout: 8000 });
  assert.ok(
    falso.llamadas.some(
      (c) => c[1].endsWith("routero_aplicar") && (c[2]["p_cambios"] ?? {})["nombre"] === "Cliente Real"
    )
  );
  await ir(pg, "#/config/demo", "#sec-demo [data-a=cargar]");
  await pg.click("#sec-demo [data-a=cargar]");
  await pg.waitForFunction(() => LP.datos.hayDemo());
  const antes = enviadas(falso).length;
  await ir(pg, "#/inicio", "#mp-aviso");
  await pg.click("#mp-aviso [data-mp=borrar]");
  await pg.locator(".modal .modal-pie button", { hasText: "Borrar material de prueba" }).click();
  await pg.waitForFunction(() => !LP.datos.hayDemo());
  assert.ok(
    JSON.stringify(await filas_clientes(pg)) === JSON.stringify(["Público en general", "Cliente Real"]) &&
      enviadas(falso).length === antes
  );
  paso("Lo real creado antes sobrevive al cargar y borrar el material de prueba (que no manda nada al servidor)");
  let bases = await pg.evaluate(NOMBRES_BASES);
  assert.ok(
    !bases.includes("lapopular") && bases.filter((b) => b.startsWith("routero-emp-")).length === 1,
    JSON.stringify(bases)
  );
  assert.equal(await pg.evaluate(() => localStorage.getItem("lapopular:marca-cache")), null);

  // ---- 4) another company on the same device ----
  await pg.click("#btn-salir");
  await pg.waitForSelector("#lg-correo");
  assert.equal(await pg.evaluate(() => localStorage.getItem("routero:empresa-pendiente")), null);
  await crear_empresa(pg, url, "Ferretería Dos", "dos@x.com");
  assert.equal(await pg.evaluate(() => LP.datos.config().marca.nombre), "Ferretería Dos");
  assert.ok(
    JSON.stringify(await filas_clientes(pg)) === JSON.stringify(["Público en general"]) &&
      (await pg.evaluate(() => LP.datos.productos().length)) === 0
  );
  assert.ok(
    !(await pg.innerText("body")).includes("Panadería") && !(await pg.innerText("body")).includes("Cliente Real")
  );
  await ir(pg, "#/inicio", "#mp-vacia");
  assert.ok(!(await pg.innerText("body")).includes("Este dispositivo guarda datos de otra empresa"));
  await pg.screenshot({ path: path.join(CAP, `${nombre}-vacia-segunda.png`) });
  bases = await pg.evaluate(NOMBRES_BASES);
  assert.ok(
    bases.filter((b) => b.startsWith("routero-emp-")).length === 2 && !bases.includes("lapopular"),
    JSON.stringify(bases)
  );
  paso(
    "Cerrar sesión y crear otra empresa en el mismo dispositivo: vacía, con su nombre, sin nada de la primera (dos bases distintas, ninguna 'lapopular')"
  );

  // ---- 5) back to the first ----
  await pg.click("#btn-salir");
  await pg.waitForSelector("#lg-correo");
  await entrar_y_esperar(pg, url, "luna@x.com");
  assert.equal(await pg.evaluate(() => LP.datos.config().marca.nombre), "Panadería Luna");
  assert.deepEqual(await filas_clientes(pg), ["Público en general", "Cliente Real"]);
  paso("Volver a la primera empresa: conserva lo suyo (Cliente Real) y nada de la segunda");
  assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
  assert.ok(!errores.length, `Errores de consola: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 peticiones a otros servidores y 0 errores de consola");
  await ctx.close();
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== empresa vacía: ${rutas[c]} ==`);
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
