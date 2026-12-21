/* Company logo in private Storage (Playwright + Chrome). Supabase is simulated in memory; real requests are blocked.
   1) Settings → Empresa: choose a PNG → it is reduced (≤ 60 KB) and uploaded to <empresa>/logo/<uuid>.<ext>; the brand holds
      "storage:<path>" (never bytes), the header and the receipt use the authenticated in-memory copy.
   2) The saved brand sent to the server carries the reference only; removing the logo sends "".
   3) A second device downloads the logo from the reference (nothing kept on the device: reload = download again).
   4) A logo in bytes (the old way) shows nothing, prints nothing and is cleaned from the config.
   5) First-run wizard: choosing a logo uploads it and keeps the reference. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { IDIOMA_ES } from "./idioma_es.mts";
import { servidorEstatico } from "./ayuda_servidor.mts";
import { rutaIndex, RAIZ_INDEX } from "./ayuda_pagina.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the invented catalog as fixture (pruebas/datos-prueba/)

declare const LP: any; // page global of the app
declare const lsrv: any; // in-memory fake Supabase state (window.lsrv, set by SETUP)
declare const lsesion: any; // fake session (window.lsesion, set by SETUP)

const COMPANY = "e0000000-0000-4000-8000-000000000001";
const LOGO_PATH = new RegExp(`^${COMPANY}/logo/[0-9a-f-]{36}\\.(png|jpeg)$`);

function png(route: string, w = 300, h = 100, color: number[] = [200, 30, 30]): void {
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => color).flat())]);
  const data = zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)));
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
      chunk("IDAT", data),
      chunk("IEND", Buffer.alloc(0)),
    ])
  );
}

/* Fake Supabase: Storage (private bucket) and the brand RPC with the same rule as the server (own company, logo folder, object exists). */
const SETUP = async (state: any) => {
  (window as any).lsrv = state || { archivos: {}, subidas: 0, descargas: 0, peticiones: [], marca: {} };
  const s = lsrv;
  const sb = {
    storage: {
      from: (bucket: string) => {
        if (bucket !== "routero-fotos") throw Error("bucket incorrecto");
        return {
          upload: async (route: string, blob: Blob, options: any) => {
            s.subidas++;
            if (options.upsert) throw Error("no sobrescribir");
            if (s.archivos[route]) return { error: { statusCode: 409, message: "ResourceAlreadyExists" } };
            if (blob.size > 61440 || !/^image\/(webp|jpeg|png)$/.test(blob.type)) {
              return { error: { statusCode: 413, message: "fuera del límite del bucket" } };
            }
            s.archivos[route] = await new Promise((ok, bad) => {
              const r = new FileReader();
              r.onload = () => ok(r.result);
              r.onerror = bad;
              r.readAsDataURL(blob);
            });
            return { data: { path: route } };
          },
          download: async (route: string) => {
            s.descargas++;
            if (!s.archivos[route]) return { error: { message: "no existe" } };
            return { data: await (await fetch(s.archivos[route])).blob() };
          },
        };
      },
    },
    rpc: async (name: string, a: any) => {
      s.peticiones.push({ nombre: name, args: JSON.parse(JSON.stringify(a)) });
      if (name !== "routero_guardar_marca") throw Error("RPC inesperada " + name);
      const logo = a.p_marca.logo;
      if (logo) {
        const route = String(logo).slice(8);
        if (!String(logo).startsWith("storage:" + a.p_empresa + "/logo/") || !s.archivos[route]) {
          return { error: { code: "22023", message: "marca invalida: logo" } };
        }
      }
      s.marca = a.p_marca;
      return { data: { estado: "aplicada" } };
    },
  };
  (window as any).lsesion = {
    empresaId: "e0000000-0000-4000-8000-000000000001",
    usuarioId: "a0000000-0000-4000-8000-000000000001",
    rol: "dueno",
  };
  LP.login = {
    activo: true,
    sesion: () => lsesion,
    cliente: () => sb,
    // the real one is a closure over the live Supabase session; same payload: the brand keys of config.marca
    subirMarca: () => {
      const src = LP.datos.config().marca || {};
      const brand: any = {};
      for (const k of [
        "nombre",
        "nombreCorto",
        "eslogan",
        "logo",
        "colorPrincipal",
        "colorAcento",
        "telefono",
        "email",
        "sitioWeb",
        "ciudad",
        "estado",
        "logoEnRecibo",
      ]) {
        if (src[k] !== undefined) brand[k] = src[k];
      }
      return sb.rpc("routero_guardar_marca", { p_empresa: lsesion.empresaId, p_marca: brand });
    },
  };
};

async function context(nav: Browser, url: string, withWizard = false): Promise<{ ctx: BrowserContext; p: Page }> {
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      IDIOMA_ES +
      "window.LP_SIN_LOGIN=true;window.LP_SIN_SPLASH=true;window.LP_SIN_SW=true;" +
      (withWizard ? "" : "window.LP_SIN_ASISTENTE=true;")
  );
  await rutasFotos(ctx);
  await ctx.route("**/*.supabase.co/**", (r) => r.abort()); // never a real backend
  const p = await ctx.newPage();
  await p.goto(url);
  await p.waitForSelector("body.listo");
  return { ctx, p };
}

const SALE = {
  id: "v1",
  tipo: "venta",
  ticket: 1,
  fecha: "2026-12-05T10:00:00",
  cliente: { nombre: "Cafetería Aurora" },
  lineas: [{ descripcion: "A", cajas: 1, precio: 100, unidades: 1 }],
  subtotal: 100,
  total: 100,
  estado: "abierta",
};

async function main(): Promise<void> {
  rutaIndex(); // renders app/out if needed (the app page comes from Next)
  const { puerto: port, cerrar: close } = await servidorEstatico(RAIZ_INDEX);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logo-"));
  const file = path.join(tmp, "logo.png");
  png(file);
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const url = `http://127.0.0.1:${port}/index.html`;

      // ---------- 1) Settings → Empresa: upload, reference, header, receipt ----------
      const { ctx: c1, p: p1 } = await context(nav, url);
      await p1.evaluate(SETUP, null);
      await p1.evaluate(() => {
        location.hash = "#/config/empresa";
      });
      await p1.waitForSelector("#ce-logo", { state: "attached" });
      await p1.locator("#ce-logo").setInputFiles(file);
      await p1.waitForFunction(
        () => ((document.querySelector("#ce-logo-vista img") as HTMLImageElement | null)?.naturalWidth ?? 0) > 0
      );
      const uploaded: string[] = await p1.evaluate(() => Object.keys(lsrv.archivos));
      assert.equal(uploaded.length, 1, "one object uploaded");
      assert.match(uploaded[0], LOGO_PATH);
      const bytes: number = await p1.evaluate(() => {
        const d: string = Object.values(lsrv.archivos)[0] as string;
        return Math.floor(((d.length - d.indexOf(",") - 1) * 3) / 4);
      });
      assert.ok(bytes > 0 && bytes <= 60 * 1024, `logo ≤ 60 KB (${bytes})`);
      await p1.waitForFunction(
        () => ((document.querySelector("#marca-logo") as HTMLImageElement | null)?.naturalWidth ?? 0) > 0
      );
      assert.ok(
        (await p1.evaluate(() => (document.querySelector("#marca-logo") as HTMLImageElement).src)).startsWith(
          "data:image/"
        ),
        "the header paints the authenticated in-memory copy"
      );
      await p1.locator("#ce-logo-recibo").check();
      await p1.locator("[data-g]").click();
      await p1.waitForFunction(() => lsrv.peticiones.some((x: any) => x.nombre === "routero_guardar_marca"));
      const ref: string = "storage:" + uploaded[0];
      const saved = await p1.evaluate(() => lsrv.peticiones.at(-1).args);
      assert.equal(saved.p_marca.logo, ref);
      assert.equal(saved.p_marca.logoEnRecibo, true);
      assert.ok(!JSON.stringify(saved).includes("base64"), "no bytes in the brand RPC");
      assert.equal(await p1.evaluate(() => LP.datos.config().marca.logo), ref);
      assert.ok(
        !(await p1.evaluate(() => JSON.stringify(LP.datos.config()))).includes("data:image"),
        "no bytes in config"
      );
      const lines = await p1.evaluate(
        (v) =>
          LP.recibo
            .lineasVenta(v, { config: LP.datos.config(), pagos: [], pagado: 0, saldo: 100, cols: 42 })
            .filter((l: any) => l.tipo === "imagen" && l.etiqueta === "[logo]"),
        SALE
      );
      assert.equal(lines.length, 1, "the receipt has the logo");
      assert.ok(lines[0].src.startsWith("data:image/"), "taken from the in-memory copy");
      console.log(
        "✓ Configuración → Empresa: el logo se reduce, se sube a <empresa>/logo/, la marca guarda solo la referencia; encabezado y recibo usan la copia en memoria"
      );

      // ---------- 2) remove the logo ----------
      await p1.evaluate(() => {
        location.hash = "#/config/empresa";
      });
      await p1.waitForSelector("#ce-logo-vista img");
      await p1.locator("[data-a=quitar-logo]").click();
      await p1.locator("[data-g]").click();
      await p1.waitForFunction(() => lsrv.peticiones.at(-1).args.p_marca.logo === "");
      assert.equal(await p1.evaluate(() => LP.datos.config().marca.logoEnRecibo), false);
      await p1.waitForFunction(() => document.querySelectorAll("#marca-logo").length === 0);
      console.log("✓ Quitar el logo envía una cadena vacía y desaparece del encabezado");

      // ---------- 3) second device: download from the reference; nothing kept on the device ----------
      const state = await p1.evaluate(() => lsrv);
      const { ctx: c2, p: p2 } = await context(nav, url);
      await p2.evaluate(SETUP, { ...state, descargas: 0, peticiones: [] });
      await p2.evaluate((r) => {
        const c = LP.datos.config();
        c.marca.logo = r;
        c.marca.logoEnRecibo = true;
        LP.datos.guardarConfig(c);
        LP.marca.aplicar();
      }, ref);
      await p2.waitForFunction(
        () => ((document.querySelector("#marca-logo") as HTMLImageElement | null)?.naturalWidth ?? 0) > 0
      );
      assert.equal(await p2.evaluate(() => lsrv.descargas), 1, "one authenticated download");
      assert.equal(await p2.evaluate((r) => LP.fotosStorage.logoEnMemoria(r).startsWith("data:image/"), ref), true);
      await p2.reload();
      await p2.waitForSelector("body.listo");
      assert.equal(
        await p2.evaluate((r) => (LP.fotosStorage ? LP.fotosStorage.logoEnMemoria(r) : "x"), ref),
        "",
        "a reload keeps no copy"
      );
      assert.deepEqual(
        await p2.evaluate(async () => (await indexedDB.databases()).map((d) => d.name)),
        [],
        "nothing in IndexedDB"
      );
      console.log(
        "✓ Segundo dispositivo: el logo se descarga con la sesión desde la referencia y no queda nada en el dispositivo"
      );

      // ---------- 4) the old way: a logo in bytes shows nothing and prints nothing ----------
      await p2.evaluate(SETUP, { ...state, descargas: 0, peticiones: [] });
      const old = await p2.evaluate(async (v) => {
        const png64 =
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        const c = LP.datos.config();
        c.marca.logo = png64;
        c.marca.logoEnRecibo = true;
        LP.marca.vistaPrevia({ logo: png64 });
        const has = document.querySelectorAll("#marca-logo").length;
        const lineas = LP.recibo
          .lineasVenta(v, { config: c, pagos: [], pagado: 0, saldo: 100, cols: 42 })
          .filter((l: any) => l.tipo === "imagen" && l.etiqueta === "[logo]").length;
        return { hay: has, lineas };
      }, SALE);
      assert.deepEqual(old, { hay: 0, lineas: 0 });
      console.log("✓ Un logo en bytes (el camino viejo) no se muestra ni se imprime");
      await c1.close();
      await c2.close();

      // ---------- 5) first-run wizard ----------
      const { ctx: c3, p: p3 } = await context(nav, url, true);
      await p3.evaluate(SETUP, null);
      // the wizard opens by itself on an empty company: step 1 (business type) → step 2 (name, colors, logo)
      await p3.locator(".as-opciones .opcion-var").first().click();
      await p3.locator("#as-sig").click();
      await p3.waitForSelector("#as-logo", { state: "attached" });
      await p3.locator("#as-logo").setInputFiles(file);
      await p3.waitForFunction(
        () => ((document.querySelector("#as-logo-vista img") as HTMLImageElement | null)?.naturalWidth ?? 0) > 0
      );
      const objects: string[] = await p3.evaluate(() => Object.keys(lsrv.archivos));
      assert.equal(objects.length, 1);
      assert.match(objects[0], LOGO_PATH);
      await p3.fill("#as-nombre", "Distribuidora Sol");
      await p3.locator("#as-sig").click();
      await p3.waitForFunction(() => lsrv.peticiones.some((x: any) => x.nombre === "routero_guardar_marca"));
      const brand = await p3.evaluate(() => lsrv.peticiones.at(-1).args.p_marca);
      assert.equal(brand.logo, "storage:" + objects[0]);
      assert.equal(brand.logoEnRecibo, true);
      assert.ok(!JSON.stringify(brand).includes("base64"));
      console.log("✓ Asistente: elegir el logo lo sube a Storage y la marca guarda la referencia");
      await c3.close();
    } finally {
      await nav.close();
    }
  } finally {
    await close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await main();
}
