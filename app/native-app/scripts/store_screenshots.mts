/*
  native-app/scripts/store_screenshots.mts — Screenshots for App Store Connect and Google Play, ONLY with invented material.
  It is a tool, not a test: it generates the images in native-app/screenshots/ (see STORES.md).

  Usage (from app/):  node native-app/scripts/store_screenshots.mts [output_folder]        (default native-app/screenshots/)

  What it does
    1. Copies the app to a temporary folder and runs `node build.js` there (the app source only carries the neutral seed: no catalog,
       prices or customers of La Popular). The real repository is NOT modified and the screenshots ALWAYS come from that neutral build.
    2. Opens dist/index.html in Chrome with the simulated Supabase of e2e_login.mts (a real server is never touched; any other
       network request is blocked), signs in with an invented account, creates an invented company ("Harbor Fresh Supply") and loads
       the sample material (LP.datos.cargarDemo) with a fixed seed (window.LP_SEMILLA_EJEMPLO): the same material always comes out.
    3. Takes: home, point of sale (with a ticket put together), customers, catalog, deliveries and receipt, in English, in three sizes:
          iphone-6.7  1290×2796 (viewport 430×932, scale 3) · iphone-6.5 1284×2778 · iphone-6.3 1206×2622
          ipad-13     2064×2752 (viewport 1032×1376, scale 2)
          android     1080×1920 (viewport 360×640, scale 3)
    4. Reviews the text of every screen: if "La Popular", "Coca", "Pepsi", "Philly" or similar shows up, it fails.
*/
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import * as L from "../../tests/e2e_login.mts"; // simulated Supabase server, the one of the tests

declare const LP: any; // page global of the app

const HERE = import.meta.dirname;
const RAIZ = path.dirname(path.dirname(HERE)); // app/

const OUTPUT = process.argv.length > 2 ? path.resolve(process.argv[2]) : path.join(RAIZ, "native-app", "screenshots");
const SEED = 20261201;
const FORBIDDEN =
  /la popular|popular distribu|coca|pepsi|sprite|takis|goya|red bull|philly|phila\b|thepopular|267 ?304/i;

// folder, CSS width, CSS height, scale, mobile → pixels = width×scale × height×scale
const DEVICES: [string, number, number, number, boolean][] = [
  ["iphone-6.7", 430, 932, 3, true], // 1290×2796
  ["iphone-6.5", 428, 926, 3, true], // 1284×2778 (mandatory if there is no 6.9″ one)
  ["iphone-6.3", 402, 874, 3, true], // 1206×2622
  ["ipad-13", 1032, 1376, 2, false],
  ["android", 360, 640, 3, true],
];
// file, route
const SCREENS: [string, string | null][] = [
  ["01-home", "#/inicio"],
  ["02-point-of-sale", "#/pos"],
  ["03-customers", "#/clientes"],
  ["04-catalog", "#/catalogo"],
  ["05-deliveries", "#/entregas"],
  ["06-receipt", null],
];

/** node_modules goes into the copy with real files, not as a symbolic link: Turbopack (Next 16) does not resolve dependencies
    linked outside the project folder, and the build failed with "Could not find the Next.js package".
    Hard links when the file system allows them (instant and takes no disk); otherwise a copy. The build does not write inside
    node_modules, so the repository files do not change. */
function copiarDependencias(origin: string, target: string): void {
  fs.mkdirSync(target, { recursive: true });
  for (const e of fs.readdirSync(origin, { withFileTypes: true })) {
    const src = path.join(origin, e.name);
    const dst = path.join(target, e.name);
    if (e.isSymbolicLink()) {
      fs.symlinkSync(fs.readlinkSync(src), dst);
    } else if (e.isDirectory()) {
      copiarDependencias(src, dst);
    } else {
      try {
        fs.linkSync(src, dst);
      } catch {
        fs.copyFileSync(src, dst);
      }
    }
  }
  fs.chmodSync(target, fs.statSync(origin).mode);
}

export function buildNeutral(): { tmp: string; url: string } {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "routero-capturas-"));
  const dst = path.join(tmp, "repo");
  const ignore = new Set([
    ".git",
    "node_modules",
    "native-app",
    "dist",
    "screenshots",
    "__pycache__",
    "www",
    "android",
    "ios",
    ".env",
    "out",
    ".next",
  ]);
  fs.cpSync(RAIZ, dst, { recursive: true, dereference: true, filter: (src) => !ignore.has(path.basename(src)) });
  // build.js renders the page with Next (next/react live in node_modules)
  copiarDependencias(path.join(RAIZ, "node_modules"), path.join(dst, "node_modules"));
  // login configured by the test (fake Supabase)
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("ROUTERO_")));
  for (const cmd of [["node", "build.js"]]) {
    const r = spawnSync(cmd[0], cmd.slice(1), {
      cwd: dst,
      encoding: "utf8",
      env: env,
      maxBuffer: 256 * 1024 * 1024,
    });
    if (r.status !== 0) {
      fs.rmSync(tmp, { recursive: true, force: true }); // do not leave the copy (with its dependencies) in the temp folder
      console.error(`failed ${cmd.join(" ")}:
${r.stdout.slice(-800)}${r.stderr.slice(-800)}`);
      process.exit(1);
    }
  }
  return { tmp, url: path.join(dst, "dist", "index.html") };
}

async function context(
  nav: Browser,
  fake: L.FakeServer,
  w: number,
  h: number,
  scale: number,
  mobile: boolean
): Promise<{ ctx: BrowserContext; pg: Page; errores: string[] }> {
  const ctx = await nav.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    locale: "en-US",
  });
  await ctx.addInitScript(
    "window.LP_SIN_LEGAL = true; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; " +
      `window.LP_SEMILLA_EJEMPLO = ${SEED};` +
      L.ROUTERO_INIT
  );
  // Store screenshots show the sample company as a real one would look: hide the "you are viewing
  // test data" box and the "Test" tags that only exist in sample-data mode. Nothing else is altered.
  await ctx.addInitScript(`
      (function () {
        function limpiar() {
          var a = document.getElementById('mp-aviso'); if (a) a.style.display = 'none';
          document.querySelectorAll('.insignia.neutro').forEach(function (e) { if (e.textContent.trim() === 'Test') e.style.display = 'none'; });
          document.querySelectorAll('.marca-demo').forEach(function (e) { e.style.display = 'none'; });
        }
        new MutationObserver(limpiar).observe(document, { childList: true, subtree: true });
      })();
    `);
  await ctx.route(new RegExp("^https?://(?!" + L.escapeText(L.HOST) + ")"), async (route, req) => {
    fake.externas.push(req.url());
    await route.abort();
  });
  await ctx.route(new RegExp("^https://" + L.escapeText(L.HOST) + "/"), (route, req) => fake.manejar(route, req));
  await ctx.routeWebSocket(new RegExp("^wss://" + L.escapeText(L.HOST) + "/"), () => {});
  const pg = await ctx.newPage();
  const errors: string[] = [];
  pg.on("pageerror", (e) => {
    errors.push(String(e));
  });
  return { ctx, pg, errores: errors };
}

async function run(url: string, nav: Browser): Promise<number> {
  let total = 0;
  for (const [folder, w, h, scale, mobile] of DEVICES) {
    const fake = new L.FakeServer(
      { "owner@example.com": { clave: "sample-pass-1234", nombre: "Alex Rivera" } },
      { "owner@example.com": [] }
    );
    const { ctx, pg, errores: errors } = await context(nav, fake, w, h, scale, mobile);
    await pg.goto(url);
    await pg.waitForSelector("#lg-correo");
    await pg.fill("#lg-correo", "owner@example.com");
    await pg.fill("#lg-clave", "sample-pass-1234");
    await pg.click("#lg-entrar");
    await pg.waitForSelector("#lg-empresa");
    await pg.fill("#lg-empresa", "Harbor Fresh Supply");
    await pg.click("#lg-crear-ok");
    await pg.waitForSelector("body.listo");
    const ok = await pg.evaluate(() => {
      const D = LP.datos;
      const ok = D.cargarDemo();
      const c = D.config();
      c.empresa = Object.assign({}, c.empresa, { nombre: "Harbor Fresh Supply", telefono: "(555) 010-0142" });
      c.vendedorActual = "Alex Rivera";
      D.guardarConfig(c);
      return ok;
    });
    assert.ok(ok, "cargarDemo did not load the test material");
    await pg.waitForTimeout(600);
    fs.mkdirSync(path.join(OUTPUT, folder), { recursive: true });
    for (const [name, route] of SCREENS) {
      if (route === null) {
        // receipt of a sample sale (preview, no printer)
        await pg.evaluate(() => {
          location.hash = "#/ventas";
        });
        await pg.waitForTimeout(500);
        await pg.evaluate(() => {
          const D = LP.datos,
            ps = D.productos().filter((p: any) => p.demo),
            cl = D.clientes().filter((c: any) => c.demo)[0];
          const lines = [
            [0, 4],
            [2, 6],
            [4, 2],
          ].map(([i, boxes]) => {
            const p = ps[i],
              v = p.variantes[0];
            return {
              productoId: p.id,
              varianteId: v.id,
              descripcion: p.nombre + " " + (v.tamano || ""),
              cajas: boxes,
              precio: v.precio,
              unidades: v.unidades,
            };
          });
          const sale = D.registrarVenta(
            { tipo: "venta", clienteId: cl.id, lineas: lines },
            { metodo: "Efectivo", monto: 5000, recibido: 5000 }
          );
          const v = sale && sale.id ? sale : D.ventas().slice(-1)[0];
          v.demo = false;
          v.notas = "";
          v.invoice = "INV-1007"; // on the receipt, the «*** TEST - NO VALUE ***» band is only for test sales
          LP.impresion.vistaPrevia({ tipo: "venta", id: v.id });
        });
        await pg.waitForSelector(".modal #vp-papel");
      } else {
        await pg.evaluate((r) => {
          location.hash = r;
        }, route);
        await pg.waitForTimeout(700);
        if (route === "#/pos") {
          // a ticket with two lines
          for (const [k, boxes] of [
            [0, "3"],
            [2, "5"],
          ] as const) {
            await pg.locator("#pos-resultados .renglon-var").nth(k).click();
            await pg.waitForSelector("#sv-agregar");
            await pg.locator(`.modal .teclado button[data-k="${boxes}"]`).click();
            await pg.click("#sv-agregar");
            await pg.waitForSelector("#sv-agregar", { state: "detached" });
            await pg.waitForTimeout(300);
          }
          await pg.waitForTimeout(5500); // let the "Added" notices go away
          const n = await pg.locator("#pos-lineas .lt-fila").count();
          assert.ok(n === 2, `el ticket no quedó con 2 renglones: ${n}`);
          await pg.evaluate(() => {
            const t = document.querySelector("#pos-cobrar");
            if (window.innerWidth < 800 && t) t.scrollIntoView({ block: "end" });
          });
          await pg.waitForTimeout(300);
        }
      }
      await pg.waitForTimeout(400);
      const text = await pg.evaluate(() => document.body.innerText);
      const bad = FORBIDDEN.exec(text);
      assert.ok(!bad, `${folder}/${name} muestra texto prohibido: '${bad?.[0]}'`);
      const file = path.join(OUTPUT, folder, `${folder}-${name}.png`);
      await pg.screenshot({ path: file });
      total += 1;
      if (route === null) {
        await pg.keyboard.press("Escape");
      }
    }
    assert.ok(
      !fake.externas.length,
      `peticiones fuera del servidor simulado: ${JSON.stringify(fake.externas.slice(0, 3))}`
    );
    assert.ok(!errors.length, `errores de página: ${JSON.stringify(errors.slice(0, 3))}`);
    await ctx.close();
    console.log(`  ${folder}: ${SCREENS.length} capturas`);
  }
  return total;
}

async function main(): Promise<void> {
  const { tmp, url } = buildNeutral();
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const n = await run("file://" + url, nav);
      console.log(`OK: ${n} screenshots in ${OUTPUT}`);
    } finally {
      await nav.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await main();
}
