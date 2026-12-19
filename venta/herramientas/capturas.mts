/*
  venta/herramientas/capturas.mts — The app screenshots of the sales website (venta/public/img/app-*-{en,es}.webp), from a SIGNED-IN
  test account, ONLY with invented material. It is a tool, not a test.

  Usage (from the repository root, after `npm ci --prefix app --workspaces=false` and `npm ci --prefix venta --workspaces=false`):
      node venta/herramientas/capturas.mts                 writes venta/public/img/ and the width/height in venta/contenido/demos/*.json
      node venta/herramientas/capturas.mts --salida DIR    writes the .webp files to DIR instead (nothing in the repository changes)

  What it does
    1. Builds the app in a temporary copy (armarNeutro of app/app-nativa/scripts/capturas_tiendas.mts: neutral seed, no company data).
    2. Opens it in Chrome with the simulated Supabase of the tests (e2e_login.mts; a real server is never touched and any other request
       is blocked and fails the run), signs in as an invented owner, creates "Sample Distributing" and loads the sample material with a
       fixed seed, so the app shows what a signed-in customer sees (no "Local mode", no tour, no "Data saved on this device").
       As in the store screenshots, the "Test" tags and the sample-data box are hidden; nothing else on the page is altered.
    3. Takes, in English and Spanish: point of sale with a 3-line ticket (desktop), deliveries and payments (desktop, cropped without the
       sidebar), and driver mode for tomorrow (phone). Encodes WebP in Chrome itself (no image library, no Python).
    4. Fails loudly, with what it expected and what it found, when: the POS total is not the one the alt text of
       venta/contenido/demos/pos.json announces, a screen shows text that names a real company, Spanish text shows up in an English
       screenshot, the page throws, or anything tries to reach the network.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import * as L from "../../app/pruebas/e2e_login.mts";
import { armarNeutro } from "../../app/app-nativa/scripts/capturas_tiendas.mts";

declare const LP: any; // page global of the app

const VENTA = path.dirname(import.meta.dirname);
const DEMOS = path.join(VENTA, "contenido", "demos");
const i = process.argv.indexOf("--salida");
const SALIDA = i > 0 ? path.resolve(process.argv[i + 1]) : path.join(VENTA, "public", "img");
const ESCRIBIR_DEMOS = i < 0;
const SEMILLA = 20261123;
const NOMBRE = "Sample Distributing";
const RECORTE = { x: 240, y: 0, width: 1040, height: 440 }; // without the sidebar: easier to read as a thumbnail
const PROHIBIDO =
  /la popular|popular distribu|coca|pepsi|sprite|takis|goya|red bull|philly|phila\b|thepopular|267 ?304/i;
// words that only appear when the English screen fell back to Spanish (checked on the English screenshots)
const ESPANOL = /\b(Cobrar|COBRAR|ninguna|parada entregada|Entregas|Clientes|Guardar|Cancelar)\b/;
const CALIDAD = 0.84;

type Idioma = "en" | "es";

async function abrir(nav: Browser, idioma: Idioma, movil: boolean) {
  const falso = new L.Falso(
    { "owner@example.com": { clave: "sample-pass-1234", nombre: "Alex Rivera" } },
    { "owner@example.com": [] }
  );
  const ctx = await nav.newContext({
    viewport: movil ? { width: 390, height: 780 } : { width: 1280, height: 800 },
    deviceScaleFactor: movil ? 2 : 1.5,
    isMobile: movil,
    hasTouch: movil,
    locale: idioma === "en" ? "en-US" : "es-US",
  });
  await ctx.addInitScript(
    "window.LP_SIN_LEGAL = true; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; " +
      `window.LP_IDIOMA_INICIAL = '${idioma}'; window.LP_SEMILLA_EJEMPLO = ${SEMILLA};` +
      L.ROUTERO_INIT
  );
  // same as the store screenshots: the sample company looks like a real one (no "Test" tags, no "you are viewing test data" box)
  await ctx.addInitScript(`
      (function () {
        function limpiar() {
          var a = document.getElementById('mp-aviso'); if (a) a.style.display = 'none';
          document.querySelectorAll('.insignia.neutro').forEach(function (e) { if (e.textContent.trim() === 'Test' || e.textContent.trim() === 'Prueba') e.style.display = 'none'; });
          document.querySelectorAll('.marca-demo').forEach(function (e) { e.style.display = 'none'; });
        }
        new MutationObserver(limpiar).observe(document, { childList: true, subtree: true });
      })();
    `);
  await ctx.route(new RegExp("^https?://(?!" + L.escapar(L.HOST) + ")"), async (route, req) => {
    falso.externas.push(req.url());
    await route.abort();
  });
  await ctx.route(new RegExp("^https://" + L.escapar(L.HOST) + "/"), (route, req) => falso.manejar(route, req));
  await ctx.routeWebSocket(new RegExp("^wss://" + L.escapar(L.HOST) + "/"), () => {});
  const pg = await ctx.newPage();
  const errores: string[] = [];
  pg.on("pageerror", (e) => errores.push(String(e)));
  return { ctx, pg, errores, falso };
}

async function entrar(pg: Page, url: string, idioma: Idioma): Promise<void> {
  await pg.goto(url);
  await pg.waitForSelector("#lg-correo");
  await pg.fill("#lg-correo", "owner@example.com");
  await pg.fill("#lg-clave", "sample-pass-1234");
  await pg.click("#lg-entrar");
  await pg.waitForSelector("#lg-empresa");
  await pg.fill("#lg-empresa", NOMBRE);
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("body.listo");
  const ok = await pg.evaluate(
    ([n, en]) => {
      const D = LP.datos;
      const c = D.config(); // trucks first: the sample deliveries are assigned to the trucks that exist when it loads
      c.empresa = Object.assign({}, c.empresa, { nombre: n });
      c.marca = Object.assign({}, c.marca, { nombre: n, nombreCorto: n });
      c.camiones = [
        { id: "CAM-1", nombre: LP.t("sy.o") + " 1", capacidad: 450 },
        { id: "CAM-2", nombre: LP.t("sy.o") + " 2", capacidad: 450 },
      ];
      D.guardarConfig(c);
      const ok = D.cargarDemo();
      const g = D.clientes().filter((x: any) => x.id === "CL-0000")[0];
      if (g && en) g.nombre = "Walk-in customer";
      return ok;
    },
    [NOMBRE, idioma === "en"] as const
  );
  assert.ok(ok, "cargarDemo did not load the sample material");
  const lang = await pg.evaluate(() => document.documentElement.lang);
  assert.equal(lang, idioma, `the app opened in '${lang}', expected '${idioma}'`);
}

async function ir(pg: Page, ruta: string, listo: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, ruta);
  await pg.waitForSelector(listo);
  await pg.evaluate(() => window.scrollTo(0, 0));
  await pg.waitForTimeout(400); // the route's own entrance motion
}

/** PNG from Playwright → WebP encoded by Chrome's own canvas (same quality as the old Python tool). */
async function webp(conv: Page, png: Buffer): Promise<Buffer> {
  const b64 = await conv.evaluate(
    async ([datos, q]) => {
      const img = new Image();
      img.src = "data:image/png;base64," + datos;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      const url = c.toDataURL("image/webp", q);
      if (!url.startsWith("data:image/webp")) throw new Error("this Chrome cannot encode WebP: " + url.slice(0, 30));
      return url.slice(url.indexOf(",") + 1);
    },
    [png.toString("base64"), CALIDAD] as const
  );
  return Buffer.from(b64, "base64");
}

type Hecha = { nombre: string; ancho: number; alto: number };

async function guardar(pg: Page, conv: Page, nombre: string, idioma: Idioma, clip?: typeof RECORTE): Promise<Hecha> {
  const texto = await pg.evaluate(() => document.body.innerText);
  const malo = PROHIBIDO.exec(texto);
  assert.ok(!malo, `${nombre} shows text that names a real company: '${malo?.[0]}'`);
  if (idioma === "en") {
    const es = ESPANOL.exec(texto);
    assert.ok(
      !es,
      `${nombre} (English) shows Spanish text: '${es?.[0]}' — an untranslated string in the app (report it, don't patch it here)`
    );
  }
  const png = await pg.screenshot(clip ? { type: "png", clip } : { type: "png" });
  const datos = await webp(conv, png);
  fs.writeFileSync(path.join(SALIDA, nombre + ".webp"), datos);
  const [ancho, alto] = await conv.evaluate(async (d) => {
    const img = new Image();
    img.src = "data:image/webp;base64," + d;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, datos.toString("base64"));
  console.log(`  ✓ ${nombre}.webp ${ancho}×${alto} (${Math.round(datos.length / 1024)} KB)`);
  return { nombre, ancho, alto };
}

function totalEsperado(idioma: Idioma): string {
  const alt = JSON.parse(fs.readFileSync(path.join(DEMOS, "pos.json"), "utf8")).alt[idioma] as string;
  const m = /\$[\d,]+\.\d\d/.exec(alt);
  assert.ok(m, `venta/contenido/demos/pos.json alt.${idioma} names no total: ` + alt);
  return m[0];
}

/** The ticket's variants: rows 1, 3 and 5 of the English list; Spanish sorts the list differently, so it reuses the same variants
    (by data-v) and both languages show the same ticket and total. */
let elegidas: string[] = [];

async function pos(pg: Page, idioma: Idioma): Promise<void> {
  await ir(pg, "pos", "#pos-resultados .renglon-var");
  if (idioma === "en") {
    const filas = pg.locator("#pos-resultados .renglon-var");
    elegidas = [];
    for (const k of [0, 2, 4]) elegidas.push((await filas.nth(k).getAttribute("data-v")) ?? "");
  }
  assert.ok(
    elegidas.length === 3 && elegidas.every(Boolean),
    "no variants chosen for the ticket (the English run goes first)"
  );
  for (const [k, cajas] of [
    [0, "12"],
    [1, "8"],
    [2, "6"],
  ] as const) {
    await pg.locator(`#pos-resultados .renglon-var[data-v="${elegidas[k]}"]`).click();
    await pg.waitForSelector("#sv-agregar");
    for (const d of cajas) await pg.locator(`.modal .teclado button[data-k="${d}"]`).click();
    await pg.click("#sv-agregar");
    await pg.waitForSelector("#sv-agregar", { state: "detached" });
  }
  const n = await pg.locator("#pos-lineas .lt-fila").count();
  assert.equal(n, 3, `the ticket should have 3 lines, it has ${n}`);
  await pg.waitForSelector(".toast", { state: "detached", timeout: 15000 }); // the "Added" notices are gone
  await pg.evaluate(() => window.scrollTo(0, 0));
  const total = totalEsperado(idioma);
  const boton = (await pg.locator("#pos-cobrar").innerText()).replace(/\s+/g, " ");
  assert.ok(
    boton.includes(total),
    `the POS total (${idioma}) is not the one venta/contenido/demos/pos.json describes: expected ${total}, the charge button says '${boton}'`
  );
}

function manana(): string {
  const d = new Date(Date.now() + 864e5);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

async function correr(url: string, nav: Browser, conv: Page): Promise<Hecha[]> {
  const hechas: Hecha[] = [];
  for (const idioma of ["en", "es"] as const) {
    for (const movil of [false, true]) {
      const { ctx, pg, errores, falso } = await abrir(nav, idioma, movil);
      await entrar(pg, url, idioma);
      if (!movil) {
        await pos(pg, idioma);
        hechas.push(await guardar(pg, conv, "app-pos-" + idioma, idioma));
        await ir(pg, "entregas", "#contenido > *");
        hechas.push(await guardar(pg, conv, "app-deliveries-" + idioma, idioma, RECORTE));
        await ir(pg, "pagos", "#contenido > *");
        hechas.push(await guardar(pg, conv, "app-payments-" + idioma, idioma, RECORTE));
      } else {
        await ir(pg, "entregas/chofer?fecha=" + manana(), "#contenido > *");
        hechas.push(await guardar(pg, conv, "app-driver-" + idioma, idioma));
      }
      assert.deepEqual(falso.externas, [], "requests outside the simulated server");
      assert.deepEqual(errores, [], "page errors");
      await ctx.close();
    }
  }
  return hechas;
}

/** The <img> of each demo carries width/height: they must be the real size of the file the tool just wrote. */
function actualizarDemos(hechas: Hecha[]): void {
  for (const f of fs.readdirSync(DEMOS).filter((n) => n.endsWith(".json"))) {
    const p = path.join(DEMOS, f);
    const d = JSON.parse(fs.readFileSync(p, "utf8"));
    const h = hechas.filter((x) => "/img/" + x.nombre + ".webp" === d.image?.en)[0];
    if (!h) continue;
    const es = hechas.filter((x) => "/img/" + x.nombre + ".webp" === d.image.es)[0];
    assert.ok(
      es && es.ancho === h.ancho && es.alto === h.alto,
      `${f}: the English and Spanish screenshots differ in size`
    );
    if (d.width !== h.ancho || d.height !== h.alto) {
      console.log(`  ✓ ${f}: width/height ${d.width}×${d.height} → ${h.ancho}×${h.alto}`);
      d.width = h.ancho;
      d.height = h.alto;
      fs.writeFileSync(p, JSON.stringify(d, null, 2) + "\n");
    }
  }
}

async function main(): Promise<void> {
  fs.mkdirSync(SALIDA, { recursive: true });
  const { tmp, url } = armarNeutro();
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const conv = await (await nav.newContext()).newPage();
      const hechas = await correr("file://" + url, nav, conv);
      assert.equal(hechas.length, 8, `expected 8 screenshots, made ${hechas.length}`);
      if (ESCRIBIR_DEMOS) actualizarDemos(hechas);
      console.log(`OK: ${hechas.length} screenshots in ${path.relative(process.cwd(), SALIDA) || "."}`);
    } finally {
      await nav.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

await main();
