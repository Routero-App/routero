/*
  tests/e2e_photos.mts — Reference photos of products (Playwright + Chrome).
  Usage: node tests/e2e_photos.mts        (runs `node build.js` first; uses dist/sitio and dist/index.html)

  A) dist/sitio served over http (like Cloudflare Pages, with service worker):
     1. POS: every row carries a fixed 48 px thumbnail, loading=lazy and decoding=async; the ones with a photo really load;
        without a photo → a neutral placeholder of the SAME size (the layout does not jump).
     2. Tapping the thumbnail opens the viewer and does NOT add the product to the order; tapping the row does add it.
     3. The service worker does NOT precache the photos and does not store them when they are viewed (no photo cache exists).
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
import { IDIOMA_ES } from "./language_es.mts";
import { servidorEstatico } from "./helper_server.mts";
import { INIT as SEMILLA_REAL, fotoPrivada } from "./seed_la_popular.mts"; // the invented catalog as fixture (tests/test-data/)

declare const LP: any; // page global of the app

const ROOT = path.resolve(import.meta.dirname, "..");
const SITE = path.join(ROOT, "dist", "sitio");
const UNIQUE = path.join(ROOT, "dist", "index.html");
const CAP = path.join(ROOT, "tests", "screenshots");
fs.mkdirSync(CAP, { recursive: true });
let n = 0;

function step(t: string): void {
  n++;
  console.log("  " + String(n).padStart(2) + ". " + t);
}

/** PNG with a gradient (not a trivial image) to test the reduction. */
function png(route: string, w = 900, h = 700): void {
  const rows = Buffer.alloc(h * (1 + w * 3));
  let o = 0;
  for (let y = 0; y < h; y++) {
    rows[o++] = 0;
    for (let x = 0; x < w; x++) {
      rows[o++] = Math.floor((x * 255) / w) & 255;
      rows[o++] = Math.floor((y * 255) / h) & 255;
      rows[o++] = 120;
    }
  }
  const chunk = (t: string, d: Buffer): Buffer => {
    const type = Buffer.from(t, "latin1");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([type, d])));
    return Buffer.concat([length, type, d, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  fs.writeFileSync(
    route,
    Buffer.concat([
      Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
      chunk("IHDR", header),
      chunk("IDAT", zlib.deflateSync(rows)),
      chunk("IEND", Buffer.alloc(0)),
    ])
  );
}

async function context(nav: Browser, errors: string[], urlHttp = false): Promise<{ ctx: BrowserContext; pg: Page }> {
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 }, acceptDownloads: false });
  await ctx.addInitScript(
    SEMILLA_REAL +
      IDIOMA_ES +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;" +
      (urlHttp ? "" : " window.LP_SIN_SW = true;")
  );
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`consola: ${m.text()}`);
  });
  pg.on("pageerror", (e) => errors.push(`error de página: ${e.message}`));
  return { ctx, pg };
}

async function go(pg: Page, r: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, r);
  await pg.waitForTimeout(250);
}

async function searchPos(pg: Page, q: string): Promise<void> {
  await go(pg, "pos/nueva");
  await pg.fill("#pos-q", q);
  await pg.waitForTimeout(350);
}

const REDUCE_LIST = () => {
  const m = document.querySelectorAll(".renglon-var .foto-mini img");
  if (m.length) m[m.length - 1].scrollIntoView();
}; // the list scrolls inside the left panel: bring the last rows into view so their lazy photos load
const ALL_LOADED = () =>
  Array.from(document.querySelectorAll(".renglon-var .foto-mini img")).every(
    (i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0
  );

async function partA(nav: Browser, url: string, tmp: string): Promise<void> {
  const errors: string[] = [];
  const { ctx, pg } = await context(nav, errors, true);
  const requested: string[] = [];
  pg.on("request", (r) => {
    if (r.url().includes("/datos-empresas/")) requested.push(r.url());
  });
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  await pg.waitForFunction(() => navigator.serviceWorker.ready.then((r) => !!r.active));

  // 1) thumbnails in the POS -----------------------------------------------------------------
  assert.ok(!requested.length, "al abrir la app no se piden fotos: " + JSON.stringify(requested.slice(0, 3)));
  await searchPos(pg, "coca");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  const rows = pg.locator(".renglon-var");
  assert.ok((await rows.count()) >= 5);
  const attributes: string[][] = await pg.evaluate(() =>
    Array.from(document.querySelectorAll(".renglon-var .foto-mini img")).map((i) => [
      i.getAttribute("loading")!,
      i.getAttribute("decoding")!,
      i.getAttribute("width")!,
      i.getAttribute("height")!,
    ])
  );
  assert.ok(
    attributes.length && attributes.every((a) => JSON.stringify(a) === JSON.stringify(["lazy", "async", "48", "48"])),
    JSON.stringify(attributes.slice(0, 3))
  );
  await pg.evaluate(REDUCE_LIST);
  await pg.waitForFunction(ALL_LOADED);
  const boxes: number[][] = await pg.evaluate(() =>
    Array.from(document.querySelectorAll(".renglon-var .foto-mini")).map((e) => {
      const r = e.getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    })
  );
  assert.ok(
    boxes.every((c) => c[0] === 48 && c[1] === 48),
    JSON.stringify(boxes)
  );
  step(`POS: ${boxes.length} renglones con miniatura 48×48, lazy y async, y las fotos cargan de verdad`);
  // without photo → placeholder of the same size
  await searchPos(pg, "aloevine");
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
  step("Product without a photo: a neutral placeholder of the same size (the layout doesn't jump)");
  await pg.screenshot({ path: path.join(CAP, "fotos-pos-sin-foto.png") });

  // 2) viewer: tapping the thumbnail does not add to the order ----------------------------------------
  await searchPos(pg, "coca");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  assert.equal(
    (await pg.locator("#pos-cuenta").innerText()).toLowerCase(),
    "productos en ticket (0)",
    await pg.locator("#pos-cuenta").innerText()
  );
  await pg.locator(".renglon-var .foto-mini[data-ver-foto]").first().click();
  await pg.waitForSelector(".modal .foto-visor img");
  assert.equal(await pg.locator(".modal .teclado").count(), 0, "tapping the photo must not open the quantity dialog");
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
    "the product must not have been added"
  );
  step("Tapping the thumbnail opens the viewer (large photo) and adds nothing to the order");
  await pg.locator(".renglon-var").first().click();
  await pg.waitForSelector(".modal .teclado");
  await pg.locator(".modal .modal-x").click();
  await pg.waitForSelector(".modal", { state: "detached" });
  step("Tapping the row still opens the quantity as always");

  // 3) service worker: neither precaches photos nor stores them on the fly -------------------------------
  const r = await pg.evaluate(async () => {
    const out: { precarga: string[]; claves: string[] } = { precarga: [], claves: await caches.keys() };
    for (const k of out.claves) {
      const c = await caches.open(k);
      const ks = (await c.keys()).map((x) => x.url);
      out.precarga = out.precarga.concat(ks.filter((u) => u.includes("/datos-empresas/")));
    }
    return out;
  });
  assert.ok(!r.precarga.length, "el service worker no debe precargar fotos: " + JSON.stringify(r.precarga.slice(0, 3)));
  assert.ok(
    !r.claves.includes("fotos-referencia-v1"),
    "ya no existe la copia al vuelo de fotos: " + r.claves.join(", ")
  );
  step("Service worker: 0 photos precached and none saved when viewed (no on-the-fly copy or photo cache)");

  // 4) upload an own photo ---------------------------------------------------------------------
  const large = path.join(tmp, "foto.png");
  png(large);
  const pid: string = await pg.evaluate(() => LP.datos.productos().filter((p: any) => p.nombre === "Aloevine")[0].id);
  await go(pg, "catalogo/" + pid);
  await pg.waitForSelector("#pf-foto-vista");
  assert.equal(await pg.locator("#pf-foto-vista .foto-mini.sin-foto").count(), 1);
  // no photo link field: the security policy only lets the app show pictures it keeps itself (tester, Dec 10)
  assert.equal(await pg.locator('input[name="fotoUrl"], #pf-foto').count(), 0);
  let [fc] = await Promise.all([pg.waitForEvent("filechooser"), pg.click("button[data-a=foto-producto]")]);
  await fc.setFiles(large);
  await pg.waitForSelector("#pf-foto-vista img");
  const d: string = await pg.evaluate(() => document.querySelector("#pf-foto-vista img")!.getAttribute("src")!);
  const width: number = await pg.evaluate(
    () => (document.querySelector("#pf-foto-vista img") as HTMLImageElement).naturalWidth
  );
  const kb = (d.length * 3) / 4 / 1024;
  assert.ok(d.startsWith("data:image/webp") || d.startsWith("data:image/jpeg"), d.slice(0, 30));
  assert.ok(width <= 300 && kb <= 60, JSON.stringify([width, kb]));
  step(`Foto propia del producto: reducida a ${width} px y ${kb.toFixed(1)} KB (${d.split(";")[0].slice(5)})`);
  // a presentation with an own photo
  [fc] = await Promise.all([pg.waitForEvent("filechooser"), pg.click('button[data-a=foto-var][data-i="0"]')]);
  await fc.setFiles(large);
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
  await searchPos(pg, "aloevine");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  const srcs: string[] = await pg.evaluate(() =>
    Array.from(document.querySelectorAll(".renglon-var .foto-mini img")).map((i) => i.getAttribute("src")!.slice(0, 22))
  );
  assert.ok(srcs.length >= 1 && srcs.every((s) => s.startsWith("data:image/")), JSON.stringify(srcs));
  await pg.screenshot({ path: path.join(CAP, "fotos-pos-propia.png") });
  step("Saved as a data URL on the product and the presentation; shows in the POS");

  // remove photo: it does not come back with the seed merge
  await pg.screenshot({ path: path.join(CAP, "fotos-ficha.png") });
  const sid: string = await pg.evaluate(() => LP.datos.productos().filter((p: any) => p.nombre === "7 Up")[0].id);
  assert.ok(await pg.evaluate((id) => !!LP.datos.producto(id).foto, sid), "7 Up carries a photo from the seed");
  await go(pg, "catalogo/" + sid);
  await pg.waitForSelector("button[data-a=quitar-foto-producto]");
  await pg.click("button[data-a=quitar-foto-producto]");
  await pg.click("button[data-a=guardar]");
  await pg.waitForFunction(() => /#\/catalogo\/P/.test(location.hash));
  await pg.waitForTimeout(500);
  assert.equal(await pg.evaluate((id) => LP.datos.producto(id).foto, sid), "");
  assert.ok(
    await pg.evaluate((id) => !!LP.datos.producto(id).variantes[0].foto, sid),
    "the presentations' photos are not touched"
  );
  step("Remove photo: saved empty and the presentations' photos are not touched");

  // 5) permissions --------------------------------------------------------------------------------
  const put = (role: string) =>
    pg.evaluate((rol) => LP.permisos.poner({ rol, nombre: "Ana", empresaId: "x", usuarioId: "u" }), role);
  assert.equal(await pg.evaluate(() => LP.fotos.canEdit()), true);
  await put("vendedor");
  assert.equal(await pg.evaluate(() => LP.fotos.canEdit()), false);
  await put("despacho");
  assert.equal(await pg.evaluate(() => LP.fotos.canEdit()), false);
  await put("dueno");
  assert.equal(await pg.evaluate(() => LP.fotos.canEdit()), true);
  await put("vendedor");
  await go(pg, "catalogo");
  await pg.waitForSelector(".renglon-var .foto-mini");
  assert.equal(await pg.locator("button[data-a=foto-producto]").count(), 0);
  step(
    "Only the owner (catalogo:editar) changes photos; salesperson and dispatch don't, but they do see the thumbnails"
  );
  await ctx.close();
  assert.ok(!errors.length, "Errores de consola: " + JSON.stringify(errors));
  step("0 errores de consola");
}

async function partB(nav: Browser, _tmp: string): Promise<void> {
  const errors: string[] = [];
  const { ctx, pg } = await context(nav, errors);
  const requested: string[] = [];
  pg.on("request", (r) => {
    if ((r.url().startsWith("file:") || r.url().startsWith("http")) && r.url() !== "file://" + UNIQUE)
      requested.push(r.url());
  });
  await pg.goto("file://" + UNIQUE);
  await pg.waitForSelector("body.listo");
  await searchPos(pg, "coca");
  await pg.waitForSelector(".renglon-var .foto-mini");
  assert.equal(
    await pg.locator(".renglon-var .foto-mini img").count(),
    0,
    "the single file doesn't carry the package's photos"
  );
  assert.ok((await pg.locator(".renglon-var .foto-mini.sin-foto").count()) >= 5);
  assert.ok(!requested.length, JSON.stringify(requested.slice(0, 3)));
  step("Single file: a neutral placeholder instead of the package's photos, without requesting files");
  await pg.screenshot({ path: path.join(CAP, "fotos-archivo-unico.png") });
  const pid: string = await pg.evaluate(() => LP.datos.productos().filter((p: any) => p.nombre === "Aloevine")[0].id);
  await pg.evaluate((id) => {
    const p = LP.datos.producto(id);
    p.foto =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    LP.datos.guardarProducto(p);
  }, pid);
  await searchPos(pg, "aloevine");
  await pg.waitForSelector(".renglon-var .foto-mini img");
  step("…but one's own photo (data URL) does show");
  await ctx.close();
  assert.ok(!errors.length, "Errores de consola: " + JSON.stringify(errors));
  step("0 errores de consola");
}

async function main(): Promise<void> {
  const r = spawnSync("node", ["build.js"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fotos-"));
  // the fixture's reference photos are not in any build: served from tests/test-data/ as the seed fixture expects
  const { puerto: port, cerrar: close } = await servidorEstatico(SITE, fotoPrivada);
  let failures = 0;
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const parts: [string, () => Promise<void>][] = [
        ["A) dist/sitio por http", () => partA(nav, `http://127.0.0.1:${port}/index.html`, tmp)],
        ["B) dist/index.html (archivo único)", () => partB(nav, tmp)],
      ];
      for (const [name, f] of parts) {
        console.log(`\n== fotos: ${name} ==`);
        try {
          await f();
          console.log("  OK");
        } catch (e) {
          failures++;
          console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        }
      }
    } finally {
      await nav.close();
    }
  } finally {
    await close();
  }
  console.log("\n" + (!failures ? "TODO OK" : `${failures} parte(s) con fallas`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
