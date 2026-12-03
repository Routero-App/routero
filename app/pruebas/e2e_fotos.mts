/*
  pruebas/e2e_fotos.mts — Reference photos of products (Playwright + Chrome).
  Usage: node pruebas/e2e_fotos.mts        (runs `node build.js` first; uses dist/sitio and dist/index.html)

  A) dist/sitio served over http (like Cloudflare Pages, with service worker):
     1. POS: every row carries a fixed 48 px thumbnail, loading=lazy and decoding=async; the ones with a photo really load;
        without a photo → a neutral placeholder of the SAME size (the layout does not jump).
     2. Tapping the thumbnail opens the viewer and does NOT add the product to the order; tapping the row does add it.
     3. The service worker does NOT precache the photos and stores them on the fly (cache-first) the first time they are requested.
     4. Upload an own photo from the product sheet and from a presentation: it is reduced to ≤ 300 px / ≤ 60 KB,
        stored as a data URL and shown in the POS; "Remove photo" removes it and the seed merge does not bring it back.
     5. Permissions: whoever cannot edit the catalog cannot change photos.
  B) dist/index.html (single file): it looks fine without the package's photos (neutral placeholder, no file requests or console errors),
     but an own photo does show.
*/
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { expect } from "@playwright/test";
import { IDIOMA_ES } from "./idioma_es.mts";
import { servidorEstatico } from "./ayuda_servidor.mts";
import { INIT as SEMILLA_REAL, fotoPrivada } from "./semilla_la_popular.mts"; // the pilot's real catalog as fixture (privado/la-popular/)

declare const LP: any; // page global of the app

const RAIZ = path.resolve(import.meta.dirname, "..");
const SITIO = path.join(RAIZ, "dist", "sitio");
const UNICO = path.join(RAIZ, "dist", "index.html");
const CAP = path.join(RAIZ, "pruebas", "capturas");
fs.mkdirSync(CAP, { recursive: true });
let n = 0;

function paso(t: string): void {
  n++;
  console.log("  " + String(n).padStart(2) + ". " + t);
}

/** PNG with a gradient (not a trivial image) to test the reduction. */
function png(ruta: string, w = 900, h = 700): void {
  const filas = Buffer.alloc(h * (1 + w * 3));
  let o = 0;
  for (let y = 0; y < h; y++) {
    filas[o++] = 0;
    for (let x = 0; x < w; x++) {
      filas[o++] = Math.floor((x * 255) / w) & 255;
      filas[o++] = Math.floor((y * 255) / h) & 255;
      filas[o++] = 120;
    }
  }
  const trozo = (t: string, d: Buffer): Buffer => {
    const tipo = Buffer.from(t, "latin1");
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([tipo, d])));
    return Buffer.concat([largo, tipo, d, crc]);
  };
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(w, 0);
  cabecera.writeUInt32BE(h, 4);
  cabecera.set([8, 2, 0, 0, 0], 8);
  fs.writeFileSync(
    ruta,
    Buffer.concat([
      Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
      trozo("IHDR", cabecera),
      trozo("IDAT", zlib.deflateSync(filas)),
      trozo("IEND", Buffer.alloc(0)),
    ])
  );
}

async function contexto(nav: Browser, errores: string[], urlHttp = false): Promise<{ ctx: BrowserContext; pg: Page }> {
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 }, acceptDownloads: false });
  await ctx.addInitScript(
    SEMILLA_REAL +
      IDIOMA_ES +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_LOGIN = true;" +
      (urlHttp ? "" : " window.LP_SIN_SW = true;")
  );
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(`consola: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errores.push(`error de página: ${e.message}`));
  return { ctx, pg };
}

async function ir(pg: Page, r: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, r);
  await pg.waitForTimeout(250);
}

async function buscarPos(pg: Page, q: string): Promise<void> {
  await ir(pg, "pos/nueva");
  await pg.fill("#pos-q", q);
  await pg.waitForTimeout(350);
}

const REDUCIR_LISTA = () => {
  const m = document.querySelectorAll(".renglon-var .foto-mini img");
  if (m.length) m[m.length - 1].scrollIntoView();
}; // the list scrolls inside the left panel: bring the last rows into view so their lazy photos load
const TODAS_CARGADAS = () =>
  Array.from(document.querySelectorAll(".renglon-var .foto-mini img")).every(
    (i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0
  );

async function parteA(nav: Browser, url: string, tmp: string): Promise<void> {
  const errores: string[] = [];
  const { ctx, pg } = await contexto(nav, errores, true);
  const pedidas: string[] = [];
  pg.on("request", (r) => {
    if (r.url().includes("/datos-empresas/")) pedidas.push(r.url());
  });
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  await pg.waitForFunction(() => navigator.serviceWorker.ready.then((r) => !!r.active));

  // 1) thumbnails in the POS -----------------------------------------------------------------
  assert.ok(!pedidas.length, "al abrir la app no se piden fotos: " + JSON.stringify(pedidas.slice(0, 3)));
  await buscarPos(pg, "coca");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  const filas = pg.locator(".renglon-var");
  assert.ok((await filas.count()) >= 5);
  const atributos: string[][] = await pg.evaluate(() =>
    Array.from(document.querySelectorAll(".renglon-var .foto-mini img")).map((i) => [
      i.getAttribute("loading")!,
      i.getAttribute("decoding")!,
      i.getAttribute("width")!,
      i.getAttribute("height")!,
    ])
  );
  assert.ok(
    atributos.length && atributos.every((a) => JSON.stringify(a) === JSON.stringify(["lazy", "async", "48", "48"])),
    JSON.stringify(atributos.slice(0, 3))
  );
  await pg.evaluate(REDUCIR_LISTA);
  await pg.waitForFunction(TODAS_CARGADAS);
  const cajas: number[][] = await pg.evaluate(() =>
    Array.from(document.querySelectorAll(".renglon-var .foto-mini")).map((e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    })
  );
  assert.ok(
    cajas.every((c) => c[0] === 48 && c[1] === 48),
    JSON.stringify(cajas)
  );
  paso(`POS: ${cajas.length} renglones con miniatura 48×48, lazy y async, y las fotos cargan de verdad`);
  // without photo → placeholder of the same size
  await buscarPos(pg, "aloevine");
  await pg.waitForSelector(".renglon-var .foto-mini.sin-foto");
  assert.equal(await pg.locator(".renglon-var .foto-mini.sin-foto img").count(), 0);
  const c: number[] = await pg.evaluate(() => {
    const r = document.querySelector(".renglon-var .foto-mini.sin-foto")!.getBoundingClientRect();
    return [Math.round(r.width), Math.round(r.height)];
  });
  assert.ok(
    c[0] === 48 && c[1] === 48 && (await pg.locator(".renglon-var .foto-mini.sin-foto svg").count()) >= 1,
    JSON.stringify(c)
  );
  paso("Producto sin foto: marcador neutro del mismo tamaño (el diseño no salta)");
  await pg.screenshot({ path: path.join(CAP, "fotos-pos-sin-foto.png") });

  // 2) viewer: tapping the thumbnail does not add to the order ----------------------------------------
  await buscarPos(pg, "coca");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  assert.equal(
    (await pg.locator("#pos-cuenta").innerText()).toLowerCase(),
    "productos en ticket (0)",
    await pg.locator("#pos-cuenta").innerText()
  );
  await pg.locator(".renglon-var .foto-mini[data-ver-foto]").first().click();
  await pg.waitForSelector(".modal .foto-visor img");
  assert.equal(await pg.locator(".modal .teclado").count(), 0, "tocar la foto no debe abrir el diálogo de cantidad");
  const src = (await pg.locator(".modal .foto-visor img").getAttribute("src"))!;
  assert.ok(
    src.startsWith("datos-empresas/") &&
      (await pg.evaluate(() => (document.querySelector(".modal .foto-visor img") as HTMLImageElement).naturalWidth)) > 0
  );
  await pg.screenshot({ path: path.join(CAP, "fotos-visor.png") });
  await pg.locator(".modal .modal-x").click();
  await pg.waitForSelector(".modal", { state: "detached" });
  assert.equal(
    (await pg.locator("#pos-cuenta").innerText()).toLowerCase(),
    "productos en ticket (0)",
    "el producto no debe haberse agregado"
  );
  paso("Tocar la miniatura abre el visor (foto grande) y no agrega nada al pedido");
  await pg.locator(".renglon-var").first().click();
  await pg.waitForSelector(".modal .teclado");
  await pg.locator(".modal .modal-x").click();
  await pg.waitForSelector(".modal", { state: "detached" });
  paso("Tocar el renglón sigue abriendo la cantidad como siempre");

  // 3) service worker: does not precache photos; stores them on the fly -------------------------------
  const r = await pg.evaluate(async () => {
    const out: { precarga: string[]; fotos: number } = { precarga: [], fotos: 0 };
    for (const k of await caches.keys()) {
      const c = await caches.open(k);
      const ks = (await c.keys()).map((x) => x.url);
      if (k === "fotos-referencia-v1") out.fotos = ks.filter((u) => u.includes("/datos-empresas/")).length;
      else out.precarga = out.precarga.concat(ks.filter((u) => u.includes("/datos-empresas/")));
    }
    return out;
  });
  assert.ok(!r.precarga.length, "el service worker no debe precargar fotos: " + JSON.stringify(r.precarga.slice(0, 3)));
  assert.ok(r.fotos > 0, "las fotos vistas deben quedar en la copia al vuelo");
  paso(`Service worker: 0 fotos precargadas, ${r.fotos} guardadas al vuelo al verlas (cache-first)`);
  // …and they are served from the copy without internet
  await pg.evaluate(() => 1);
  await ctx.setOffline(true);
  await buscarPos(pg, "coca");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  await pg.evaluate(REDUCIR_LISTA);
  await pg.waitForFunction(TODAS_CARGADAS);
  await ctx.setOffline(false);
  paso("Sin internet las fotos ya vistas siguen saliendo (copia del service worker)");

  // 4) upload an own photo ---------------------------------------------------------------------
  const grande = path.join(tmp, "foto.png");
  png(grande);
  const pid: string = await pg.evaluate(() => LP.datos.productos().filter((p: any) => p.nombre === "Aloevine")[0].id);
  await ir(pg, "catalogo/" + pid);
  await pg.waitForSelector("#pf-foto-vista");
  assert.equal(await pg.locator("#pf-foto-vista .foto-mini.sin-foto").count(), 1);
  let [fc] = await Promise.all([pg.waitForEvent("filechooser"), pg.click("button[data-a=foto-producto]")]);
  await fc.setFiles(grande);
  await pg.waitForSelector("#pf-foto-vista img");
  const d: string = await pg.evaluate(() => document.querySelector("#pf-foto-vista img")!.getAttribute("src")!);
  const ancho: number = await pg.evaluate(
    () => (document.querySelector("#pf-foto-vista img") as HTMLImageElement).naturalWidth
  );
  const kb = (d.length * 3) / 4 / 1024;
  assert.ok(d.startsWith("data:image/webp") || d.startsWith("data:image/jpeg"), d.slice(0, 30));
  assert.ok(ancho <= 300 && kb <= 60, JSON.stringify([ancho, kb]));
  paso(`Foto propia del producto: reducida a ${ancho} px y ${kb.toFixed(1)} KB (${d.split(";")[0].slice(5)})`);
  // a presentation with an own photo
  [fc] = await Promise.all([pg.waitForEvent("filechooser"), pg.click('button[data-a=foto-var][data-i="0"]')]);
  await fc.setFiles(grande);
  await pg.waitForSelector('.var-tarjeta[data-fila="0"] .foto-mini img');
  await expect(pg.locator('.var-tarjeta[data-fila="0"] .var-foto')).toContainText("Foto propia de esta presentación");
  await pg.click("button[data-a=guardar]");
  await pg.waitForFunction(() => /#\/catalogo\/P/.test(location.hash));
  const p: Record<string, string> = await pg.evaluate((id) => {
    const p = LP.datos.producto(id);
    return { foto: p.foto, v0: p.variantes[0].foto, v1: p.variantes[1] && p.variantes[1].foto };
  }, pid);
  assert.ok(
    p.foto.startsWith("data:image/") && p.v0.startsWith("data:image/") && !p.v1,
    JSON.stringify(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, (v || "").slice(0, 20)])))
  );
  await buscarPos(pg, "aloevine");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  const srcs: string[] = await pg.evaluate(() =>
    Array.from(document.querySelectorAll(".renglon-var .foto-mini img")).map((i) => i.getAttribute("src")!.slice(0, 22))
  );
  assert.ok(srcs.length >= 1 && srcs.every((s) => s.startsWith("data:image/")), JSON.stringify(srcs));
  await pg.screenshot({ path: path.join(CAP, "fotos-pos-propia.png") });
  paso("Guardada como data URL en el producto y la presentación; se ve en el POS");

  // remove photo: it does not come back with the seed merge
  await pg.screenshot({ path: path.join(CAP, "fotos-ficha.png") });
  const sid: string = await pg.evaluate(() => LP.datos.productos().filter((p: any) => p.nombre === "7 Up")[0].id);
  assert.ok(await pg.evaluate((id) => !!LP.datos.producto(id).foto, sid), "7 Up trae foto de la semilla");
  await ir(pg, "catalogo/" + sid);
  await pg.waitForSelector("button[data-a=quitar-foto-producto]");
  await pg.click("button[data-a=quitar-foto-producto]");
  await pg.click("button[data-a=guardar]");
  await pg.waitForFunction(() => /#\/catalogo\/P/.test(location.hash));
  await pg.waitForTimeout(500);
  assert.equal(await pg.evaluate((id) => LP.datos.producto(id).foto, sid), "");
  await pg.evaluate(() => LP.datos.guardarMeta("firmaSemilla", "vieja"));
  await pg.waitForTimeout(300);
  await pg.reload();
  await pg.waitForSelector("body.listo");
  await pg.waitForTimeout(500);
  assert.equal(
    await pg.evaluate((id) => LP.datos.producto(id).foto, sid),
    "",
    "la foto quitada no debe volver con la semilla"
  );
  assert.ok(
    await pg.evaluate((id) => !!LP.datos.producto(id).variantes[0].foto, sid),
    "las fotos de las presentaciones no se tocan"
  );
  paso("Quitar foto: se guarda vacía y la fusión de la semilla no la devuelve");

  // 5) permissions --------------------------------------------------------------------------------
  const poner = (rol: string) =>
    pg.evaluate((rol) => LP.permisos.poner({ rol, nombre: "Ana", empresaId: "x", usuarioId: "u" }), rol);
  assert.equal(await pg.evaluate(() => LP.fotos.puedeEditar()), true);
  await poner("vendedor");
  assert.equal(await pg.evaluate(() => LP.fotos.puedeEditar()), false);
  await poner("despacho");
  assert.equal(await pg.evaluate(() => LP.fotos.puedeEditar()), false);
  await poner("dueno");
  assert.equal(await pg.evaluate(() => LP.fotos.puedeEditar()), true);
  await poner("vendedor");
  await ir(pg, "catalogo");
  await pg.waitForSelector(".renglon-var .foto-mini");
  assert.equal(await pg.locator("button[data-a=foto-producto]").count(), 0);
  paso("Solo el dueño (catalogo:editar) cambia fotos; vendedor y despacho no, pero sí ven las miniaturas");
  await ctx.close();
  assert.ok(!errores.length, "Errores de consola: " + JSON.stringify(errores));
  paso("0 errores de consola");
}

async function parteB(nav: Browser, _tmp: string): Promise<void> {
  const errores: string[] = [];
  const { ctx, pg } = await contexto(nav, errores);
  const pedidas: string[] = [];
  pg.on("request", (r) => {
    if ((r.url().startsWith("file:") || r.url().startsWith("http")) && r.url() !== "file://" + UNICO)
      pedidas.push(r.url());
  });
  await pg.goto("file://" + UNICO);
  await pg.waitForSelector("body.listo");
  await buscarPos(pg, "coca");
  await pg.waitForSelector(".renglon-var .foto-mini");
  assert.equal(
    await pg.locator(".renglon-var .foto-mini img").count(),
    0,
    "el archivo único no trae las fotos del paquete"
  );
  assert.ok((await pg.locator(".renglon-var .foto-mini.sin-foto").count()) >= 5);
  assert.ok(!pedidas.length, JSON.stringify(pedidas.slice(0, 3)));
  paso("Archivo único: marcador neutro en lugar de las fotos del paquete, sin pedir archivos");
  await pg.screenshot({ path: path.join(CAP, "fotos-archivo-unico.png") });
  const pid: string = await pg.evaluate(() => LP.datos.productos().filter((p: any) => p.nombre === "Aloevine")[0].id);
  await pg.evaluate((id) => {
    const p = LP.datos.producto(id);
    p.foto =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    LP.datos.guardarProducto(p);
  }, pid);
  await buscarPos(pg, "aloevine");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  paso("…pero una foto propia (data URL) sí se ve");
  await ctx.close();
  assert.ok(!errores.length, "Errores de consola: " + JSON.stringify(errores));
  paso("0 errores de consola");
}

async function main(): Promise<void> {
  const r = spawnSync("node", ["build.js"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fotos-"));
  // the pilot's reference photos are not in any build: served from privado/la-popular/ as the seed fixture expects
  const { puerto, cerrar } = await servidorEstatico(SITIO, fotoPrivada);
  let fallas = 0;
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const partes: [string, () => Promise<void>][] = [
        ["A) dist/sitio por http", () => parteA(nav, `http://127.0.0.1:${puerto}/index.html`, tmp)],
        ["B) dist/index.html (archivo único)", () => parteB(nav, tmp)],
      ];
      for (const [nombre, f] of partes) {
        console.log(`\n== fotos: ${nombre} ==`);
        try {
          await f();
          console.log("  OK");
        } catch (e) {
          fallas++;
          console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        }
      }
    } finally {
      await nav.close();
    }
  } finally {
    await cerrar();
  }
  console.log("\n" + (!fallas ? "TODO OK" : `${fallas} parte(s) con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
