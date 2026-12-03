/*
  pruebas/e2e_extra.mts — Complementary journey (what e2e.mts does not cover).
  Usage: node pruebas/e2e_extra.mts [index|dist]
  Quote → convert into a sale · edit a sale · duplicate · customer special price in the Point of Sale · import customers CSV
  (mapping + duplicates) · import products CSV · "Not delivered" delivery → reschedule another day · suggested flavors
  (accept / remove / filter) · "No price" filter · numbering validation · change seller · 0 console errors.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Locator } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import { elegirMetodo, editarLinea } from "./pos_ayuda.mts";
import { IDIOMA_ES } from "./idioma_es.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the pilot's real catalog as fixture (privado/la-popular/)

declare const LP: any; // page global of the app

const RAIZ = path.resolve(import.meta.dirname, "..");
const CAP = path.join(RAIZ, "pruebas", "capturas");

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  const errores: string[] = [];
  let n = 0;
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  // Since 1.2 sync requires HTTPS: on file:// we turn it off to test the app alone
  await ctx.addInitScript(
    SEMILLA_REAL +
      IDIOMA_ES +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;"
  );
  await rutasFotos(ctx);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(m.text());
  });
  pg.on("pageerror", (e) => errores.push(String(e)));

  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const ir = async (r: string) => {
    await pg.evaluate((r) => {
      location.hash = "#/" + r;
    }, r);
    await pg.waitForTimeout(200);
  };
  const modal = (): Locator => pg.locator(".modal").last();
  const boton = async (t: string) => {
    await modal().locator(".modal-pie button", { hasText: t }).click();
  };
  const ev = (f: any, a?: any): Promise<any> => pg.evaluate(f, a);

  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  const coca: string = await ev(
    () =>
      LP.datos
        .productos()
        .filter((p: any) => p.nombre === "Coca-Cola")[0]
        .variantes.filter((v: any) => v.tamano.indexOf("Latas 12") === 0 && v.sabor === "Original")[0].id
  );

  const vender = async (
    clienteBusca: string | null,
    tipo = "venta",
    metodo = "Crédito",
    cajas = "3"
  ): Promise<string> => {
    await ir("pos/nueva");
    if (clienteBusca) {
      await pg.click("#pos-btn-cliente");
      await pg.fill("#bc-q", clienteBusca);
      await pg.waitForTimeout(250);
      await modal().locator("[data-id]").first().click();
    }
    if (tipo === "cotizacion") {
      await pg.click("[data-tipo=cotizacion]");
    }
    await pg.fill("#pos-q", "coca cola latas 12 oz original");
    await pg.waitForTimeout(250);
    await pg.locator(".renglon-var", { hasText: "Coca-Cola" }).first().click();
    for (const k of cajas) {
      await modal().locator(`.teclado button[data-k="${k}"]`).click();
    }
    await boton("Agregar al ticket");
    if (tipo === "venta") {
      await elegirMetodo(pg, metodo);
    }
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal #vp-papel");
    await boton("Cerrar");
    return ev(() => location.hash.split("/")[2]);
  };

  // 1) Customer special price → shows in the Point of Sale
  await ir("clientes/CL-1001");
  await pg.click("button[data-a=precio]");
  await pg.fill("#ev-q", "Coca-Cola Latas 12 oz Original");
  await pg.waitForTimeout(250);
  await modal().locator("[data-v]").first().click();
  await pg.fill("#pe-precio", "15.00");
  await boton("Guardar precio");
  await expect(pg.locator(".tarjeta", { hasText: "Precios especiales" })).toContainText("$15.00");
  await ir("pos/nueva");
  await pg.click("#pos-btn-cliente");
  await pg.fill("#bc-q", "Olney");
  await pg.waitForTimeout(250);
  await modal().locator("[data-id]").first().click();
  await pg.fill("#pos-q", "coca cola latas 12 oz original");
  await pg.waitForTimeout(250);
  await pg.locator(".renglon-var", { hasText: "Coca-Cola" }).first().click();
  assert.ok((await modal().locator("#sv-precio").inputValue()) === "15.00");
  await expect(modal()).toContainText("Precio especial");
  await boton("Agregar al ticket");
  await expect(pg.locator("#pos-lineas")).toContainText("Precio especial");
  await pg.locator("#acciones-encabezado [data-a=vaciar]").click();
  await boton("Sí, vaciar");
  paso("Precio especial del cliente aplicado y marcado en el Punto de Venta");

  // 2) Quote → convert into a sale
  const cot = await vender("Arabe", "cotizacion");
  const v = await ev((id: string) => LP.datos.venta(id), cot);
  assert.ok(v["tipo"] === "cotizacion" && v["ticket"] === null && v["cotizacion"].startsWith("COT-"));
  assert.ok((await ev((v: string) => LP.datos.variante(v).variante.existencias, coca)) === 0);
  await pg.click("a[href^='#/pos/convertir/']");
  await pg.waitForTimeout(300);
  await expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).toHaveCount(1);
  await elegirMetodo(pg, "Crédito");
  await pg.click("#pos-cobrar");
  await pg.waitForSelector(".modal #vp-papel");
  await boton("Cerrar");
  const nueva: string = await ev(() => location.hash.split("/")[2]);
  assert.ok((await ev((id: string) => LP.datos.venta(id).ticket, nueva)) === 25370);
  assert.ok((await ev((id: string) => LP.datos.venta(id).convertidaA, cot)) === nueva);
  paso(`Cotización ${v["cotizacion"]} sin número ni inventario → convertida en ticket #25370`);

  // 3) Edit the sale (no payments or delivery): same number, corrected inventory
  await ir("ventas/" + nueva);
  await pg.click("a[href^='#/pos/editar/']");
  await pg.waitForTimeout(300);
  await expect(pg.locator("#titulo")).toContainText("Editar ticket #25370");
  await editarLinea(pg, 0, { cajas: 8 }); // the quantity is edited in the ticket-line editor now
  await pg.click("#pos-cobrar");
  await pg.waitForSelector(".modal #vp-papel");
  await boton("Cerrar");
  assert.ok((await ev((id: string) => LP.datos.venta(id).ticket, nueva)) === 25370);
  assert.ok((await ev((id: string) => LP.datos.cajasVenta(LP.datos.venta(id)), nueva)) === 8);
  assert.ok((await ev((v: string) => LP.datos.variante(v).variante.existencias, coca)) === -8);
  paso("Venta editada: sigue #25370, 8 cajas, inventario corregido");

  // 4) Duplicate as a new sale
  await ir("ventas/" + nueva);
  await pg.click("a[href^='#/pos/duplicar/']");
  await pg.waitForTimeout(300);
  await expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).toHaveCount(1);
  await pg.locator("#acciones-encabezado [data-a=vaciar]").click();
  await boton("Sí, vaciar");
  paso("Duplicar carga las mismas líneas en una venta nueva");

  // 5) Not delivered → reschedule another day
  const fecha: string = await ev((id: string) => LP.datos.venta(id).entrega.fecha, nueva);
  await ir("entregas?fecha=" + fecha);
  await pg.locator(`.parada[data-v="${nueva}"] button[data-a=no-entregado]`).click();
  await pg.fill("#ne-nota", "Estaba cerrado");
  const nuevaFecha: string = await ev(() => (document.getElementById("ne-fecha") as HTMLInputElement).value);
  await boton("Reponer ese día");
  const e = await ev((id: string) => LP.datos.venta(id).entrega, nueva);
  assert.ok(e["fecha"] === nuevaFecha && e["estado"] === "pendiente" && e["nota"].includes("cerrado"));
  paso(`No entregado → repuesto el ${nuevaFecha} como pendiente`);

  // 6) Import customers from CSV with mapping and duplicates
  let csv =
    "Nombre,Dirección,Teléfono,CP,Zona,Último pedido,Días sin pedir,Día fijo,Estado,Frecuencia,Hora para llamar,Forma de contacto\n" +
    "Deli Nuevo,55 Oak St,2155550199,19120,norte,10/30/2026,13,Martes,Activo,Semanal,10 am,WhatsApp\n" +
    "Pizzaria Oeste,200 Avenida Oeste,,,Norte,,,,,,,\n" +
    ",Sin nombre,,,,,,,,,,\n";
  let ruta = `/tmp/clientes-${nombre}.csv`;
  fs.writeFileSync(ruta, csv, "utf8");
  await ir("config/importar-clientes");
  await pg.locator("#im-archivo").setInputFiles(ruta);
  await pg.waitForSelector("#im-importar");
  await expect(pg.locator("#im-paso3")).toContainText("1 nuevos");
  await expect(pg.locator("#im-paso3")).toContainText("Duplicado");
  await pg.screenshot({ path: path.join(CAP, `${nombre}-extra-importar-clientes.png`) });
  await pg.click("#im-importar");
  await boton("Importar");
  const c = await ev(() => LP.datos.clientes().filter((c: any) => c.nombre === "Deli Nuevo")[0]);
  assert.ok(
    c &&
      c["telefono"] === "215-555-0199" &&
      c["zona"] === "Norte" &&
      JSON.stringify(c["diasFijos"]) === "[2]" &&
      c["formaContacto"] === "WhatsApp"
  );
  paso("Importados clientes desde CSV (1 nuevo, 1 duplicado saltado, 1 con error)");

  // 6b) 600 customers with the EXACT columns of the sheet; "Día fijo" as "Lunes, Jueves" or "miercoles"
  const dias = ["Lunes, Jueves", "miercoles", "Martes", "viernes", "Lunes y Miércoles", ""];
  const pad = (x: number, w: number) => String(x).padStart(w, "0");
  const filasCsv = [
    "Nombre,Dirección,Teléfono,CP,Zona,Último pedido,Días sin pedir,Día fijo,Estado,Frecuencia,Hora para llamar,Forma de contacto",
  ];
  for (let i = 0; i < 600; i++) {
    filasCsv.push(
      `Negocio ${pad(i, 3)},"${100 + i} N ${(i % 60) + 1} St",267555${pad(i, 4)},191${pad(i % 50, 2)},${["Norte", "Sur", "West", "Noreste"][i % 4]},11/${pad((i % 28) + 1, 2)}/2026,${i % 30},"${dias[i % dias.length]}",${["Activo", "En Pausa"][i % 2]},Semanal,9 am,Llamada`
    );
  }
  ruta = `/tmp/clientes600-${nombre}.csv`;
  fs.writeFileSync(ruta, filasCsv.join("\n") + "\n", "utf8");
  await ir("config/importar-clientes");
  let t0 = Date.now() / 1000;
  await pg.locator("#im-archivo").setInputFiles(ruta);
  await pg.waitForSelector("#im-importar");
  const tVista = Date.now() / 1000 - t0;
  await expect(pg.locator("#im-paso3")).toContainText("600 nuevos");
  t0 = Date.now() / 1000;
  await pg.click("#im-importar");
  await boton("Importar");
  await pg.waitForFunction(
    () => LP.datos.clientes().filter((c: any) => /^Negocio \d{3}$/.test(c.nombre)).length === 600
  );
  const tImp = Date.now() / 1000 - t0;
  const d = await ev(() => {
    const c = (n: string) => LP.datos.clientes().filter((x: any) => x.nombre === n)[0].diasFijos;
    return [c("Negocio 000"), c("Negocio 001"), c("Negocio 003"), c("Negocio 004"), c("Negocio 005")];
  });
  assert.deepEqual(d, [[1, 4], [3], [5], [1, 3], []], JSON.stringify(d));
  t0 = Date.now() / 1000;
  await ir("clientes");
  await pg.waitForSelector("#c-tabla tr[data-id]");
  const tLista = Date.now() / 1000 - t0;
  const filasPintadas = await pg.locator("#c-tabla tr[data-id]").count();
  assert.ok(filasPintadas <= 50, "la lista se pinta por páginas");
  t0 = Date.now() / 1000;
  await pg.fill("#c-q", "negocio 123");
  await pg.waitForFunction(() => {
    const f = document.querySelectorAll("#c-tabla tr[data-id]");
    return f.length > 0 && f.length < 50 && [...f].some((x) => (x.textContent as string).indexOf("Negocio 123") >= 0);
  });
  const tBusca = Date.now() / 1000 - t0;
  assert.ok(tVista < 3 && tImp < 3 && tLista < 1.5 && tBusca < 1.5, JSON.stringify([tVista, tImp, tLista, tBusca]));
  paso(
    `600 clientes del CSV de la hoja: vista previa ${tVista.toFixed(2)}s, importar ${tImp.toFixed(2)}s, lista ${tLista.toFixed(2)}s (${filasPintadas} filas pintadas, por páginas), búsqueda ${tBusca.toFixed(2)}s; 'Lunes, Jueves'→[1,4], 'miercoles'→[3]`
  );

  // 7) Import products from CSV
  csv =
    "Categoría,Producto,Tamaño,Sabor,Unidades,Precio,Notas\nSnacks,Chips Prueba CSV,2 oz,Queso,48,19.99,\nSnacks,Chips Prueba CSV,2 oz,Picante,48,,\n";
  ruta = `/tmp/productos-${nombre}.csv`;
  fs.writeFileSync(ruta, csv, "utf8");
  await ir("config/importar-productos");
  await pg.locator("#im-archivo").setInputFiles(ruta);
  await pg.waitForSelector("#im-importar");
  await pg.click("#im-importar");
  await boton("Importar");
  const p = await ev(() => LP.datos.productos().filter((p: any) => p.nombre === "Chips Prueba CSV")[0]);
  assert.ok(
    p && p["variantes"].length === 2 && p["variantes"][1]["sinPrecio"] === true && p["variantes"][0]["precio"] === 1999
  );
  paso("Importado producto desde CSV con 2 variantes (una sin precio)");

  // 8) Suggested flavors: filter, accept one, remove all
  await ir("catalogo");
  await pg.click("[data-esp=sinprecio]");
  await pg.waitForTimeout(200);
  await expect(pg.locator("#li-res")).toContainText("Precio por definir");
  await pg.click("[data-esp=sugeridos]");
  await pg.waitForTimeout(200);
  const pid: string | null = await ev(
    () => LP.datos.productos().filter((p: any) => p.variantes.some((v: any) => v.sugerido && v.activo !== false))[0].id
  );
  const nSug = (id: string): Promise<number> =>
    ev((id: string) => LP.datos.producto(id).variantes.filter((v: any) => v.sugerido && v.activo !== false).length, id);
  if (pid) {
    await ir("catalogo/" + pid);
    const antes = await nSug(pid);
    await pg.locator("button[data-a=aceptar]").first().click();
    assert.ok((await nSug(pid)) === antes - 1);
    if (antes > 1) {
      await pg.locator("button[data-a=quitar-todos]").click();
      await boton("Quitar todos");
      await pg.waitForTimeout(200);
      assert.ok((await nSug(pid)) === 0);
    }
    await pg.screenshot({ path: path.join(CAP, `${nombre}-extra-sugeridos.png`) });
    paso(`Sugeridos: filtro, Aceptar uno y Quitar todos (${antes})`);
  } else {
    paso("Sugeridos: la semilla no trae variantes sugeridas (sin probar)");
  }

  // 9) Numbering: it does not allow a ticket lower than the last one used
  await ir("config/numeracion");
  await pg.fill("#cn-ticket", "25000");
  await pg.locator("#sec-numeracion [data-g]").click();
  await expect(modal()).toContainText("último usado");
  await boton("Entendido");
  paso("Numeración: no acepta un próximo ticket menor al último usado");

  // 10) Change seller from the sidebar
  await pg.click("#vendedor-actual");
  await modal().locator("[data-v='Danny']").click();
  assert.ok((await ev(() => LP.datos.config().vendedorActual)) === "Danny");
  await expect(pg.locator("#vendedor-actual")).toContainText("Danny");
  paso("Vendedor actual cambiado a Danny");

  // 11) Browser back button
  await ir("ventas");
  await ir("clientes");
  await pg.goBack();
  await pg.waitForTimeout(200);
  assert.ok((await pg.evaluate(() => location.hash)) === "#/ventas");
  paso("Botón atrás funciona con la navegación por #");

  // 12) Flat list of presentations (Part A)
  await ir("pos/nueva");
  await pg.waitForSelector("#pos-resultados .renglon-var");
  const nren = await pg.locator("#pos-resultados .renglon-var").count();
  assert.ok(0 < nren && nren <= 60, `renglones en pantalla: ${nren}`);
  const total: number = await ev(() =>
    LP.datos
      .productos()
      .reduce(
        (s: number, p: any) => s + p.variantes.filter((v: any) => v.activo !== false && p.activo !== false).length,
        0
      )
  );
  const cuenta = await pg.locator("#li-cuenta").innerText();
  assert.ok(cuenta.includes(String(total)), JSON.stringify([cuenta, total]));
  paso(`Lista plana: ${nren} renglones en pantalla de ${total} presentaciones`);
  const limpiar = (x: string) => x.replace(/\$/g, "").replace(/,/g, "").replace(/Desde/g, "").trim();
  const numeros = (xs: string[]) =>
    xs.filter((x) => /^\d+$/.test(limpiar(x).replace(/\./g, ""))).map((x) => Number(limpiar(x)));
  await pg.selectOption("#li-orden", "precioAsc");
  await pg.waitForTimeout(200);
  const precios: string[] = await ev(() =>
    [...document.querySelectorAll("#pos-resultados .renglon-var")].map((e) => e.querySelector(".negrita")!.textContent)
  );
  const nums = numeros(precios);
  assert.ok(
    JSON.stringify(nums) === JSON.stringify([...nums].sort((a, b) => a - b)) && nums.length > 5,
    JSON.stringify(nums.slice(0, 10))
  );
  await pg.selectOption("#li-orden", "precioDesc");
  await pg.waitForTimeout(200);
  const p2: string[] = await ev(() =>
    [...document.querySelectorAll("#pos-resultados .renglon-var")].map((e) => e.querySelector(".negrita")!.textContent)
  );
  const n2 = numeros(p2);
  assert.ok(JSON.stringify(n2) === JSON.stringify([...n2].sort((a, b) => b - a)) && n2[0] >= n2.at(-1)!);
  paso("Orden por precio ascendente y descendente");
  await pg.selectOption("#li-orden", "vendidos");
  await pg.waitForTimeout(200);
  const primero = pg.locator("#pos-resultados .renglon-var").first();
  await expect(primero).toContainText("en 30 días");
  await expect(primero).toContainText("Coca-Cola");
  paso("Orden por más vendidos: arriba lo vendido en los últimos 30 días");
  await pg.selectOption("#li-orden", "categoria");
  if (await pg.locator("#li-cats [data-cat]", { hasText: "Snacks" }).count())
    await pg.locator("#li-cats [data-cat]", { hasText: "Snacks" }).first().click();
  else await pg.locator("#li-cats [data-cat]").nth(2).click();
  await pg.waitForTimeout(200);
  const catSel: string = await ev(() => document.querySelector("#li-cats .activo")!.textContent);
  const catsVistas = new Set<string>(
    await ev(() => [...document.querySelectorAll("#pos-resultados .renglon-var .crece .sub")].map((e) => e.textContent))
  );
  assert.ok(
    [...catsVistas].every((c) => c.includes(catSel)),
    JSON.stringify([catSel, [...catsVistas].slice(0, 3)])
  );
  paso(`Filtro por categoría (${catSel}): solo renglones de esa categoría`);
  await pg.reload();
  await pg.waitForSelector("body.listo");
  await ir("pos/nueva");
  await pg.waitForSelector("#li-cats");
  assert.ok((await ev(() => document.querySelector("#li-cats .activo")!.textContent)) === catSel);
  paso("El filtro se recuerda al recargar");
  await pg.locator("#li-cats [data-cat='']").click();
  await pg.locator("#li-agrupar").click();
  await pg.waitForTimeout(200);
  assert.ok((await pg.locator("#pos-resultados .renglon-var").count()) === 0);
  await pg.fill("#pos-q", "coca cola");
  await pg.waitForTimeout(300);
  assert.ok((await pg.locator("#pos-resultados .tarjeta-producto").count()) >= 1);
  await pg.locator("#pos-resultados .tarjeta-producto", { hasText: "Coca-Cola" }).first().click();
  await expect(modal()).toContainText("1. Tamaño");
  await boton("Cancelar");
  paso("Agrupar por producto: vuelve la vista por producto (tamaño → sabor)");
  await pg.locator("#li-agrupar").click();
  await pg.fill("#pos-q", "");
  await pg.waitForTimeout(300);
  assert.ok((await pg.locator("#pos-resultados .renglon-var").count()) > 0);
  paso("Desagrupar: vuelve la lista plana");
  await ir("catalogo");
  await pg.waitForSelector("#k-q");
  if (await pg.locator("[data-esp].activo").count()) await pg.locator("[data-esp].activo").click(); // the special filter is remembered
  await pg.waitForSelector("#k-montaje .renglon-var");
  await pg.fill("#k-q", "coca cola latas 12 original");
  await pg.waitForTimeout(300);
  await pg.locator("#k-montaje .renglon-var").first().click();
  await pg.waitForTimeout(400);
  await expect(pg.locator(".var-tarjeta.resaltada")).toHaveCount(1);
  paso("Catálogo: tocar un renglón abre el editor con esa presentación resaltada");
  const tFiltro: number = await ev(() => {
    LP.lista.invalidar();
    const t = performance.now();
    LP.lista.filas(Object.assign(LP.lista.leerPrefs("x"), { orden: "az" }), "coca");
    return performance.now() - t;
  });
  assert.ok(tFiltro < 100, String(tFiltro));
  paso(`Filtrado y orden: ${tFiltro.toFixed(0)} ms`);

  assert.ok(!errores.length, `Errores de consola: ${JSON.stringify(errores)}`);
  paso("0 errores de consola");
  await ctx.close();
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cuales = args.length ? args : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  for (const c of cuales) {
    console.log(`\n== extra: ${rutas[c]} ==`);
    try {
      await correr(c, "file://" + rutas[c], nav);
      console.log("  OK");
    } catch (e) {
      fallas += 1;
      console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
    }
  }
  await nav.close();
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
