/*
 * pruebas/e2e_campos.mts — Custom fields of customers and products (js/28-campos.js) in Chrome with Playwright.
 * Like e2e_reportes: ALL Supabase calls go to an in-memory fake server; any other request is blocked.
 * Usage: node pruebas/e2e_campos.mts [index|dist]
 * Cases: new company without fields (clean forms) · the owner defines customer and product fields in Settings → Custom fields
 *        (labels tied to their controls, keyboard, empty/duplicate validation, order, removing a field not yet saved) and it is uploaded to the company ·
 *        customer form (required, number, yes/no) and detail · product form · CSV with one column per active field ·
 *        deactivating and renaming keep the values · importing CSV maps the column by its label · Spanish ·
 *        another device (seller / dispatch) receives the fields, edits customer values, neither configures nor edits the catalog ·
 *        0 console errors and 0 requests to other servers.
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const RAIZ = L.RAIZ;
const CAP = L.CAP;
const INGLES = 'window.LP_IDIOMA_INICIAL = "en";';

async function ir(pg: Page, ruta: string, selector: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = r;
  }, ruta);
  await pg.waitForSelector(selector);
}

function fila(pg: Page, grupo: string, n: number) {
  return pg.locator(`[data-grupo="${grupo}"] li.campo-fila`).nth(n);
}

async function agregar(
  pg: Page,
  grupo: string,
  nombre: string,
  tipo: string | null = null,
  requerido = false
): Promise<void> {
  await pg.click(`[data-grupo="${grupo}"] [data-a="agregar"]`);
  // the new field receives focus to type its name right away
  assert.ok(
    await pg.evaluate(() => document.activeElement!.matches("input[data-e=etiqueta]")),
    "el campo nuevo debe recibir el foco"
  );
  await pg.keyboard.type(nombre);
  const n = (await pg.locator(`[data-grupo="${grupo}"] li.campo-fila`).count()) - 1;
  const f = fila(pg, grupo, n);
  if (tipo) await f.locator("select[data-e=tipo]").selectOption(tipo);
  if (requerido) await f.locator("input[data-e=requerido]").check();
}

async function etiquetas(pg: Page, grupo: string): Promise<string[]> {
  return pg.evaluate(
    (g) =>
      [...document.querySelectorAll('[data-grupo="' + g + '"] input[data-e=etiqueta]')].map(
        (i) => (i as HTMLInputElement).value
      ),
    grupo
  );
}

async function toast(pg: Page): Promise<string> {
  return pg.innerText("#toasts");
}

async function esperaToast(pg: Page, texto: string): Promise<void> {
  await pg.waitForFunction((t) => document.getElementById("toasts")!.innerText.includes(t), texto, { timeout: 5000 });
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string): void => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const usuarios = {
    "dueno@x.com": { clave: "clave1234", nombre: "Dora Owner" },
    "vende@x.com": { clave: "clave1234", nombre: "Vera Seller" },
    "desp@x.com": { clave: "clave1234", nombre: "Dan Dispatch" },
  };
  const falso = new L.Falso(usuarios, {
    "dueno@x.com": [{ ...M1, rol: "dueno" }],
    "vende@x.com": [{ ...M1, rol: "vendedor" }],
    "desp@x.com": [{ ...M1, rol: "despacho" }],
  });
  let errores: string[] = [];

  // ---- 1) owner: new company, no fields ----
  let { ctx, pg, errores: errs } = await L.nuevo(nav, falso, INGLES);
  await L.entrar(pg, url, "dueno@x.com", "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
  assert.equal(await pg.evaluate(() => LP.i18n.idioma()), "en");
  const pid = await L.productoReal(pg);
  assert.equal(
    await pg.evaluate(() => LP.campos.lista("clientes").length + LP.campos.lista("productos").length),
    0,
    "una empresa nueva no trae campos"
  );
  await ir(pg, "#/clientes/nuevo", "#cf-nombre");
  assert.equal(await pg.locator(".campos-personalizados").count(), 0, "sin campos el formulario es el de siempre");
  await ir(pg, "#/catalogo/" + pid, "#pf-nombre");
  assert.equal(await pg.locator(".campos-personalizados").count(), 0);
  paso("Empresa nueva: ni listas ni secciones de campos personalizados en los formularios");

  // ---- 2) configure ----
  await ir(pg, "#/config/campos", "#campos-guardar");
  await expect(pg.locator("#sec-campos h3")).toHaveText("Custom fields");
  assert.equal(await pg.locator('a.cfg-nav-item[href="#/config/campos"]').count(), 1);
  assert.ok(
    (await pg.locator("li.campo-fila").count()) === 0 &&
      (await pg.innerText("#sec-campos")).includes("No custom fields yet.")
  );
  // saving with a nameless field warns and leaves the focus on it
  await pg.click('[data-grupo="clientes"] [data-a="agregar"]');
  await pg.click("#campos-guardar");
  assert.ok((await toast(pg)).includes("Every field needs a name."), await toast(pg));
  assert.ok(await pg.evaluate(() => document.activeElement!.matches("input[data-e=etiqueta]")));
  // remove a field that was not saved yet
  await fila(pg, "clientes", 0).locator('[data-a="quitar"]').click();
  assert.equal(await pg.locator("li.campo-fila").count(), 0);
  await agregar(pg, "clientes", "Birthday");
  await agregar(pg, "clientes", "Tax exempt", "sino");
  await agregar(pg, "clientes", "Credit limit", "numero", true);
  await agregar(pg, "productos", "Shelf life (days)", "numero");
  // repeated name (regardless of case)
  await agregar(pg, "clientes", "birthday");
  await pg.click("#campos-guardar");
  assert.ok((await toast(pg)).includes("same name"), await toast(pg));
  await fila(pg, "clientes", 3).locator('[data-a="quitar"]').click();
  // order: "Credit limit" goes up two places with the button (keyboard: Enter on the focused button)
  await fila(pg, "clientes", 2).locator('[data-a="subir"]').click();
  assert.equal(
    await pg.evaluate(() => document.activeElement!.getAttribute("data-a")),
    "subir",
    "el foco se queda en el botón que se usó"
  );
  await pg.keyboard.press("Enter");
  assert.deepEqual(
    await etiquetas(pg, "clientes"),
    ["Credit limit", "Birthday", "Tax exempt"],
    JSON.stringify(await etiquetas(pg, "clientes"))
  );
  assert.ok(
    (await fila(pg, "clientes", 0).locator('[data-a="subir"]').isDisabled()) &&
      (await fila(pg, "clientes", 2).locator('[data-a="bajar"]').isDisabled())
  );
  // accessibility: each control has its own label (for/id) and the icon buttons a name
  const sin = await pg.evaluate(() =>
    [...document.querySelectorAll("#sec-campos input, #sec-campos select")]
      .filter((c) => {
        const l = (c as HTMLInputElement).labels;
        return !(l && l.length);
      })
      .map((c) => c.outerHTML.slice(0, 80))
  );
  assert.ok(!sin.length, JSON.stringify(sin));
  const nombres = await pg.evaluate(() =>
    [...document.querySelectorAll("#sec-campos button.btn-icono")].map((b) => b.getAttribute("aria-label"))
  );
  assert.ok(
    nombres.every((x) => x) && nombres.includes("Move Credit limit up") && nombres.includes("Move Birthday down"),
    JSON.stringify(nombres)
  );
  // the type of an already saved field cannot be changed
  await pg.screenshot({ path: path.join(CAP, `${nombre}-campos-config.png`) });
  await pg.click("#campos-guardar");
  await esperaToast(pg, "Custom fields saved.");
  assert.ok(
    (await fila(pg, "clientes", 0).locator("select[data-e=tipo]").isDisabled()) &&
      (await fila(pg, "clientes", 0).locator("select[data-e=tipo]").inputValue()) === "numero"
  );
  const subida = falso.llamadas.filter((c) => c[1].endsWith("routero_guardar_personalizacion"));
  assert.ok(subida.length, "se sube a la empresa");
  const camp = subida.at(-1)![2].p_personalizacion.campos;
  assert.ok(
    JSON.stringify(camp.clientes.map((x: L.Json) => x.etiqueta)) ===
      JSON.stringify(["Credit limit", "Birthday", "Tax exempt"]) &&
      JSON.stringify(camp.productos.map((x: L.Json) => x.etiqueta)) === JSON.stringify(["Shelf life (days)"]),
    JSON.stringify(camp)
  );
  assert.ok(
    camp.clientes[0].requerido === true &&
      camp.clientes[0].tipo === "numero" &&
      camp.clientes.every((x: L.Json) => /^f[a-z0-9]{3,15}$/.test(x.id)),
    JSON.stringify(camp)
  );
  const ids: Record<string, string> = Object.fromEntries(
    [...camp.clientes, ...camp.productos].map((x: L.Json) => [x.etiqueta, x.id])
  );
  paso(
    "Settings → Custom fields: agregar, quitar un campo sin guardar, orden, avisos de vacío/repetido, etiquetas atadas, teclado; se guarda y se sube a la empresa"
  );

  // ---- 3) customer form and detail ----
  await ir(pg, "#/clientes/nuevo", "#cf-nombre");
  const etq = await pg.evaluate(() =>
    [...document.querySelectorAll(".campos-personalizados label")].map((l) => l.textContent)
  );
  assert.deepEqual(etq, ["Credit limit", "Birthday", "Tax exempt"], JSON.stringify(etq));
  assert.equal(await pg.locator(".campos-personalizados label.obligatorio").count(), 1);
  assert.ok(
    await pg.evaluate(() =>
      [...document.querySelectorAll(".campos-personalizados input, .campos-personalizados select")].every(
        (c) => (c as HTMLInputElement).labels!.length === 1
      )
    )
  );
  await pg.fill("#cf-nombre", "Tienda Prueba");
  await pg.fill("#cf-telefono", "215-555-0142");
  await pg.click("#cf-guardar");
  await expect(pg.locator(".campos-personalizados .campo-error")).toHaveText("Credit limit is required.");
  assert.equal(await pg.evaluate(() => document.activeElement!.id), "cpv-clientes-" + ids["Credit limit"]);
  await pg.fill("#cpv-clientes-" + ids["Credit limit"], "abc");
  await pg.click("#cf-guardar");
  await expect(pg.locator(".campos-personalizados .campo-error")).toHaveText("Credit limit must be a number.");
  await pg.fill("#cpv-clientes-" + ids["Credit limit"], "1,250.5");
  await pg.fill("#cpv-clientes-" + ids["Birthday"], "May 3");
  await pg.selectOption("#cpv-clientes-" + ids["Tax exempt"], "0");
  await pg.screenshot({ path: path.join(CAP, `${nombre}-campos-cliente.png`) });
  await pg.click("#cf-guardar");
  await pg.waitForSelector(".ficha-datos");
  const cid: string = await pg.evaluate(() => location.hash.split("/")[2]);
  const c = await pg.evaluate((id) => LP.datos.cliente(id).campos, cid);
  assert.deepEqual(
    c,
    { [ids["Credit limit"]]: 1250.5, [ids["Birthday"]]: "May 3", [ids["Tax exempt"]]: false },
    JSON.stringify(c)
  );
  const t0 = await pg.innerText(".ficha-datos");
  assert.ok(/Credit limit\s*1250\.5/.test(t0) && /Birthday\s*May 3/.test(t0) && /Tax exempt\s*No/.test(t0), t0);
  void (await pg.evaluate(() => LP.datos.cola().ops)).filter((o: L.Json) => o.entidad === "clientes");
  paso(
    "Cliente: obligatorio, número y sí/no se validan en el formulario; los valores quedan por id del campo y se ven en el detalle"
  );
  await pg.click(`a[href="#/clientes/${cid}/editar"]`);
  await pg.waitForSelector("#cf-nombre");
  assert.ok(
    (await pg.inputValue("#cpv-clientes-" + ids["Birthday"])) === "May 3" &&
      (await pg.inputValue("#cpv-clientes-" + ids["Tax exempt"])) === "0"
  );
  paso("Editar cliente: los valores vienen precargados");

  // Search the rendered customer list using custom-field values in both UI languages.
  await ir(pg, "#/clientes", "#c-q");
  for (const query of ["1250.5", "mAy 3", "No"]) {
    await pg.fill("#c-q", query);
    await pg.waitForTimeout(250);
    await expect(pg.locator("#c-tabla tr", { hasText: "Tienda Prueba" })).toHaveCount(1);
  }
  await pg.evaluate(() => LP.i18n.cambiar("es"));
  await ir(pg, "#/clientes", "#c-q");
  for (const query of ["1250.5", "MAY 3", "No"]) {
    await pg.fill("#c-q", query);
    await pg.waitForTimeout(250);
    await expect(pg.locator("#c-tabla tr", { hasText: "Tienda Prueba" })).toHaveCount(1);
  }
  await pg.evaluate(() => LP.i18n.cambiar("en"));
  paso("Customer list searches custom-field text, number and false in English and Spanish");
  // ---- 4) product ----
  await ir(pg, "#/catalogo/" + pid, "#pf-nombre");
  assert.deepEqual(
    await pg.evaluate(() => [...document.querySelectorAll(".campos-personalizados label")].map((l) => l.textContent)),
    ["Shelf life (days)"]
  );
  await pg.fill("#cpv-productos-" + ids["Shelf life (days)"], "x1");
  await pg.click('[data-a="guardar"]');
  await expect(pg.locator(".campos-personalizados .campo-error")).toHaveText("Shelf life (days) must be a number.");
  await pg.fill("#cpv-productos-" + ids["Shelf life (days)"], "30");
  await pg.click('[data-a="guardar"]');
  await pg.waitForFunction((id) => LP.datos.producto(id).campos, pid);
  assert.deepEqual(await pg.evaluate((id) => LP.datos.producto(id).campos, pid), { [ids["Shelf life (days)"]]: 30 });
  await pg.screenshot({ path: path.join(CAP, `${nombre}-campos-producto.png`) });
  paso("Producto: el número se valida y se guarda por id");

  // ---- 5) CSV: one column per active field ----
  async function csv(tipo: string): Promise<string[]> {
    await ir(pg, "#/config/respaldo", `[data-csv="${tipo}"]`);
    const [d] = await Promise.all([pg.waitForEvent("download"), pg.click(`[data-csv="${tipo}"]`)]);
    return fs.readFileSync((await d.path())!, "utf-8").split("\r\n");
  }
  let f = await csv("clientes");
  const cab = f[0].replace(/^﻿+/, "").split(",");
  assert.deepEqual(cab.slice(-3), ["Credit limit", "Birthday", "Tax exempt"], JSON.stringify(cab));
  const filaC = f.slice(1).filter((x) => x.includes("Tienda Prueba"))[0];
  assert.ok(filaC.endsWith(",1250.5,May 3,No"), filaC);
  f = await csv("productos");
  assert.ok(
    f[0].replace(/^﻿+/, "").split(",").at(-1) === "Shelf life (days)" && f[1].endsWith(",30"),
    JSON.stringify([f[0], f[1]])
  );
  paso("CSV de clientes y productos: columnas extra (encabezado = etiqueta, valor sí/no en el idioma de la interfaz)");

  // ---- 6) deactivating and renaming keep the values ----
  await ir(pg, "#/config/campos", "#campos-guardar");
  await fila(pg, "clientes", 2).locator("input[data-e=activo]").uncheck(); // Tax exempt
  await pg.fill(`#cpe-clientes-${ids["Credit limit"]}-name`, "Limit");
  await pg.click("#campos-guardar");
  await esperaToast(pg, "Custom fields saved.");
  await ir(pg, "#/clientes/" + cid, ".ficha-datos");
  const t1 = await pg.innerText(".ficha-datos");
  assert.ok(/Limit\s*1250\.5/.test(t1) && !t1.includes("Tax exempt"), t1);
  assert.equal(
    (await pg.evaluate((id) => LP.datos.cliente(id).campos, cid))[ids["Tax exempt"]],
    false,
    "el valor del campo desactivado sigue guardado"
  );
  await ir(pg, `#/clientes/${cid}/editar`, "#cf-nombre");
  assert.equal(await pg.locator("#cpv-clientes-" + ids["Tax exempt"]).count(), 0);
  await pg.click("#cf-guardar");
  await pg.waitForSelector(".ficha-datos");
  assert.equal(
    (await pg.evaluate((id) => LP.datos.cliente(id).campos, cid))[ids["Tax exempt"]],
    false,
    "guardar el formulario no pierde el valor oculto"
  );
  f = await csv("clientes");
  assert.deepEqual(f[0].replace(/^﻿+/, "").split(",").slice(-2), ["Limit", "Birthday"], f[0]);
  paso(
    "Desactivar oculta el campo del formulario, el detalle y el CSV sin perder el valor; renombrar conserva los valores"
  );

  // ---- 6b) a deactivated field is no longer searchable (main's search test covers active fields) ----
  await ir(pg, "#/clientes", "#c-q");
  await pg.fill("#c-q", "false");
  await pg.waitForTimeout(400);
  assert.ok(!(await pg.innerText("#c-tabla")).includes("Tienda Prueba"), "deactivated field value is not searched");
  await pg.fill("#c-q", "");
  paso("Customer search ignores values of deactivated custom fields");

  // ---- 7) import: the column is mapped by its label ----
  await ir(pg, "#/config/importar-clientes", "#im-archivo");
  await pg.setInputFiles("#im-archivo", [
    {
      name: "c.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        'Name,Phone,Limit,Birthday\nImportada SA,215-555-0188,"2,000",Jan 9\nMala SA,215-555-0189,mucho,Feb 1\n'
      ),
    },
  ]);
  await pg.waitForSelector("#im-importar");
  assert.equal(
    await pg
      .locator(`select[data-k="cp:${ids["Credit limit"]}"]`)
      .evaluate((s: HTMLSelectElement) => s.options[s.selectedIndex].textContent),
    "Limit"
  );
  assert.equal(
    await pg
      .locator(`select[data-k="cp:${ids["Birthday"]}"]`)
      .evaluate((s: HTMLSelectElement) => s.options[s.selectedIndex].textContent),
    "Birthday"
  );
  assert.ok(
    (await pg.innerText("#im-paso3")).includes("Invalid value in column Limit."),
    (await pg.innerText("#im-paso3")).slice(0, 300)
  );
  await pg.click("#im-importar");
  await pg.click("#capa-modales .btn-primario");
  await pg.waitForSelector("#im-resultado"); // there is a row with an error: the screen stays so the errors file can be downloaded
  const imp = await pg.evaluate(() => LP.datos.clientes().filter((c: L.Json) => c.nombre === "Importada SA")[0].campos);
  assert.deepEqual(imp, { [ids["Credit limit"]]: 2000, [ids["Birthday"]]: "Jan 9" }, JSON.stringify(imp));
  assert.equal(await pg.evaluate(() => LP.datos.clientes().filter((c: L.Json) => c.nombre === "Mala SA").length), 0);
  paso("Importar CSV: columnas mapeadas por etiqueta, número validado y la fila mala queda fuera con su motivo");

  // ---- 8) Spanish ----
  await pg.evaluate(() => LP.i18n.cambiar("es"));
  await ir(pg, "#/config/campos", "#campos-guardar");
  assert.equal(await pg.innerText("#sec-campos h3"), "Campos personalizados", await pg.innerText("#sec-campos h3"));
  await ir(pg, `#/clientes/${cid}/editar`, "#cf-nombre");
  assert.equal(await pg.innerText(".campos-personalizados legend"), "Campos personalizados");
  await pg.fill("#cpv-clientes-" + ids["Credit limit"], "");
  await pg.click("#cf-guardar");
  await expect(pg.locator(".campos-personalizados .campo-error")).toHaveText("Limit es obligatorio.");
  await pg.evaluate(() => LP.i18n.cambiar("en"));
  errores = errores.concat(errs);
  await ctx.close();
  paso("Español: sección, leyenda y mensajes traducidos");

  // ---- 9) other devices: they receive the fields; permissions ----
  ({ ctx, pg, errores: errs } = await L.nuevo(nav, falso, INGLES));
  await L.entrar(pg, url, "vende@x.com", "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
  assert.deepEqual(
    await pg.evaluate(() => LP.campos.lista("clientes").map((c: L.Json) => c.etiqueta)),
    ["Limit", "Birthday"],
    "el vendedor recibe los campos de la empresa"
  );
  assert.deepEqual(
    await pg.evaluate(() => [
      LP.permisos.puede("config:campos"),
      LP.permisos.puede("clientes:editar"),
      LP.permisos.puede("catalogo:editar"),
    ]),
    [false, true, false]
  );
  await ir(pg, "#/clientes/nuevo", "#cf-nombre");
  assert.equal(
    await pg.locator(".campos-personalizados input:disabled, .campos-personalizados select:disabled").count(),
    0,
    "con clientes:editar se editan"
  );
  await pg.evaluate(() => {
    location.hash = "#/config/campos";
  });
  await pg.waitForTimeout(300);
  assert.equal(await pg.locator("#campos-guardar").count(), 0, "el vendedor no configura campos");
  errores = errores.concat(errs);
  await ctx.close();
  ({ ctx, pg, errores: errs } = await L.nuevo(nav, falso, INGLES));
  await L.entrar(pg, url, "desp@x.com", "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
  assert.equal(
    await pg.evaluate(() => LP.permisos.puede("catalogo:editar")),
    false,
    "el despacho no edita el catálogo"
  );
  await pg.evaluate(() => {
    location.hash = "#/catalogo/algun-producto";
  });
  await pg.waitForTimeout(300);
  assert.ok(
    (await pg.locator(".campos-personalizados").count()) === 0 &&
      (await pg.locator('[data-a="guardar"]').count()) === 0,
    "sin permiso no hay editor de producto"
  );
  await ir(pg, "#/clientes/nuevo", "#cf-nombre");
  assert.equal(await pg.locator(".campos-personalizados").count(), 1);
  // dispatch: configures the company (config:empresa) but without catalogo:editar the products group is read-only
  const guardada = (): L.Json =>
    Object.values(falso.membresias)
      .flat()
      .filter((m) => m.empresa_id === "e-1")[0].personalizacion.campos;
  const productosAntes = guardada().productos;
  assert.ok(productosAntes && productosAntes.length, "el dueño dejó campos de productos guardados");
  await ir(pg, "#/config/campos", "#campos-guardar");
  assert.equal(
    await pg.locator('[data-grupo="productos"][data-solo-lectura] [role=note]').count(),
    1,
    "aviso de que falta el permiso del catálogo"
  );
  assert.equal(await pg.locator('[data-grupo="productos"] li.campo-fila').count(), productosAntes.length);
  assert.equal(
    await pg
      .locator(
        '[data-grupo="productos"] input:not([disabled]), [data-grupo="productos"] select:not([disabled]), [data-grupo="productos"] button:not([disabled])'
      )
      .count(),
    0,
    "todo el grupo de productos está deshabilitado"
  );
  assert.equal(
    await pg.locator('[data-grupo="clientes"] [data-a="agregar"]:not([disabled])').count(),
    1,
    "los clientes se siguen editando"
  );
  assert.equal(
    await pg.locator('[data-grupo="clientes"] input[data-e=etiqueta]:not([disabled])').count(),
    guardada().clientes.length
  );
  await agregar(pg, "clientes", "Nickname");
  await pg.click("#campos-guardar");
  await esperaToast(pg, "Custom fields saved.");
  const g = guardada();
  assert.deepEqual(
    g.productos,
    productosAntes,
    "guardar no cambia los campos de productos: " + JSON.stringify(g.productos)
  );
  assert.ok(g.clientes.at(-1).etiqueta === "Nickname" && g.clientes.length >= 3, "el campo de clientes sí se guardó");
  assert.equal(
    await pg.locator('[data-grupo="productos"] input:not([disabled])').count(),
    0,
    "sigue de solo lectura tras guardar"
  );
  errores = errores.concat(errs);
  await ctx.close();
  paso(
    "Vendedor y despacho: reciben los campos; solo con clientes:editar editan valores de clientes; no configuran; el despacho no edita el catálogo y ve los campos de productos solo de lectura (sus campos de clientes sí se guardan)"
  );

  assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
  assert.ok(!errores.length, "Errores de consola: " + JSON.stringify(errores.slice(0, 5)));
  paso("0 peticiones a otros servidores y 0 errores de consola");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cuales = args.length ? args : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const c of cuales) {
    console.log(`\n== campos: ${rutas[c]} ==`);
    try {
      await correr(c, "file://" + rutas[c], nav);
      console.log("  OK");
    } catch (e) {
      fallas += 1;
      console.log(`  FALLA: ${e instanceof Error ? e.message : String(e)}`);
      console.error(e);
    }
  }
  await nav.close();
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
