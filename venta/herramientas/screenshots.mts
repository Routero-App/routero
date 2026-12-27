/*
  venta/herramientas/screenshots.mts — The app screenshots of the sales website (venta/public/img/app-*-{en,es}.webp and .avif), from a SIGNED-IN
  test account, ONLY with invented material. It is a tool, not a test.

  Usage (from the repository root, after `npm ci --prefix app --workspaces=false` and `npm ci --prefix venta --workspaces=false`):
      node venta/herramientas/screenshots.mts                 writes venta/public/img/ and the width/height in venta/content/demos/*.json
      node venta/herramientas/screenshots.mts --salida DIR    writes the .webp files to DIR instead (nothing in the repository changes)

  What it does
    1. Builds the app in a temporary copy (buildNeutral of app/native-app/scripts/store_screenshots.mts: neutral seed, no company data).
    2. Opens it in Chrome with the simulated Supabase of the tests (e2e_login.mts; a real server is never touched and any other request
       is blocked and fails the run), signs in as an invented owner, creates "Routero Distributing" and loads the sample material with a
       fixed seed and drawn product pictures (product-pictures.mts), so the app shows what a signed-in customer sees (no "Local mode", no tour, no "Data saved on this device").
       As in the store screenshots, the "Test" tags and the sample-data box are hidden; nothing else on the page is altered.
    3. Takes, in English and Spanish: point of sale with a 3-line ticket (desktop), deliveries and payments (desktop, cropped without the
       sidebar), and driver mode for tomorrow and the list of who owes (phone). Encodes WebP in Chrome itself (no image library, no Python).
    4. Fails loudly, with what it expected and what it found, when: the POS total is not the one the alt text of
       venta/content/demos/pos.json announces, a screen shows text that names a real company, Spanish text shows up in an English
       screenshot, the page throws, or anything tries to reach the network.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import sharp, { type Sharp } from "sharp";
import * as L from "../../app/tests/e2e_login.mts";
import { drawPictures } from "./product-pictures.mts";
import { buildNeutral } from "../../app/native-app/scripts/store_screenshots.mts";

declare const LP: any; // page global of the app

const SALE = path.dirname(import.meta.dirname);
const DEMOS = path.join(SALE, "content", "demos");
const i = process.argv.indexOf("--salida");
const OUTPUT = i > 0 ? path.resolve(process.argv[i + 1]) : path.join(SALE, "public", "img");
const WRITE_DEMOS = i < 0;
const SEED = 20261123;
const NAME = "Routero Distributing";
// Matias's rule (Dec 27 2026): invented data carries his name, Routero's or the team's first names. The same number of names as the
// dictionary's "ej.negocios", because the sample material picks them by position.
const BUSINESSES =
  "Cookies & Co|Almojábanas Now|Jacobo's Café|Café Aroma|Bodega La Ceiba|Green Leaf Deli|Sunrise Diner|Dulce Vida Bakery|Empanadas & More|Blue Door Café|Corner Pantry|Luis's Deli|The Lunch Box|Tienda Mi Barrio|Fresh Stop Market|Panadería El Trigal|Coffee Lab|Snack Shack|Leo's Market|Tostadas Town|Mango Mini Mart|Pan de Casa";
const RECORTE = { x: 244, y: 0, width: 1036, height: 440 }; // without the sidebar: easier to read as a thumbnail
const LISTA = { x: 244, y: 0, width: 1036, height: 672 }; // the list of who owes, with several customers in view
const FORBIDDEN =
  /la popular|popular distribu|coca|pepsi|sprite|takis|goya|red bull|philly|phila\b|thepopular|267 ?304/i;
// words that only appear when the English screen fell back to Spanish (checked on the English screenshots)
const SPANISH = /\b(Cobrar|COBRAR|ninguna|parada entregada|Entregas|Clientes|Guardar|Cancelar)\b/;
const QUALITY = 0.84;
const SMALL_WIDTH = 1080; // the same as in src/site/pieces.tsx

type Lang = "en" | "es";

async function open(nav: Browser, language: Lang, mobile: boolean) {
  const fake = new L.FakeServer(
    { "owner@example.com": { clave: "sample-pass-1234", nombre: "Matias" } },
    { "owner@example.com": [] }
  );
  const ctx = await nav.newContext({
    viewport: mobile ? { width: 390, height: 780 } : { width: 1280, height: 800 },
    deviceScaleFactor: mobile ? 2 : 1.5,
    isMobile: mobile,
    hasTouch: mobile,
    locale: language === "en" ? "en-US" : "es-US",
  });
  await ctx.addInitScript(
    "window.LP_SIN_LEGAL = true; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; " +
      `window.LP_IDIOMA_INICIAL = '${language}'; window.LP_SEMILLA_EJEMPLO = ${SEED};` +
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
  await ctx.route(new RegExp("^https?://(?!" + L.escapeText(L.HOST) + ")"), async (route, req) => {
    fake.externas.push(req.url());
    await route.abort();
  });
  await ctx.route(new RegExp("^https://" + L.escapeText(L.HOST) + "/"), (route, req) => fake.manejar(route, req));
  // Realtime says yes to every message: without an answer the app's badge turns into "No live updates" after a few seconds.
  await ctx.routeWebSocket(new RegExp("^wss://" + L.escapeText(L.HOST) + "/"), (ws) => {
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      const list = Array.isArray(m);
      const [join, ref, topic, , sent] = list ? m : [m.join_ref, m.ref, m.topic, m.event, m.payload];
      const changes = (sent?.config?.postgres_changes ?? []).map((c: object, id: number) => ({ id, ...c }));
      const payload = { status: "ok", response: { postgres_changes: changes } };
      ws.send(
        JSON.stringify(
          list ? [join, ref, topic, "phx_reply", payload] : { join_ref: join, ref, topic, event: "phx_reply", payload }
        )
      );
    });
  });
  const pg = await ctx.newPage();
  const errors: string[] = [];
  pg.on("pageerror", (e) => errors.push(String(e)));
  return { ctx, pg, errores: errors, falso: fake };
}

async function enter(pg: Page, url: string, language: Lang): Promise<void> {
  await pg.goto(url);
  await pg.waitForSelector("#lg-correo");
  await pg.fill("#lg-correo", "owner@example.com");
  await pg.fill("#lg-clave", "sample-pass-1234");
  await pg.click("#lg-entrar");
  await pg.waitForSelector("#lg-empresa");
  await pg.fill("#lg-empresa", NAME);
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("body.listo");
  // drawn before the sample loads: everything below happens in one step, so no reply from the server can land in the middle
  const pictures = await drawPictures(pg);
  const { ok, missing } = await pg.evaluate(
    ([n, en, businesses, pictures]) => {
      const D = LP.datos;
      const translate = LP.t;
      LP.t = (key: string, ...rest: unknown[]) => (key === "ej.negocios" ? businesses : translate(key, ...rest));
      const c = D.config(); // trucks first: the sample deliveries are assigned to the trucks that exist when it loads
      c.empresa = Object.assign({}, c.empresa, { nombre: n });
      c.marca = Object.assign({}, c.marca, { nombre: n, nombreCorto: n });
      c.camiones = [
        { id: "CAM-1", nombre: LP.t("sy.o") + " 1", capacidad: 450 },
        { id: "CAM-2", nombre: LP.t("sy.o") + " 2", capacidad: 450 },
      ];
      D.guardarConfig(c);
      const ok = D.cargarDemo();
      LP.t = translate;
      const g = D.clientes().filter((x: any) => x.id === "CL-0000")[0];
      if (g && en) g.nombre = "Walk-in customer";
      const missing: string[] = [];
      for (const p of D.productos()) {
        p.foto = pictures[p.id] ?? "";
        for (const v of p.variantes) {
          v.foto = pictures[v.id] ?? "";
          if (!LP.fotos.validar(v.foto || p.foto)) missing.push(`${p.nombre} (${v.id})`);
        }
      }
      return { ok, missing };
    },
    [NAME, language === "en", BUSINESSES, pictures] as const
  );
  assert.ok(ok, "cargarDemo did not load the sample material");
  assert.deepEqual(missing, [], "sample products without a drawing in product-pictures.mts");
  const lang = await pg.evaluate(() => document.documentElement.lang);
  assert.equal(lang, language, `the app opened in '${lang}', expected '${language}'`);
}

async function go(pg: Page, route: string, ready: string): Promise<void> {
  await pg.evaluate((r) => {
    location.hash = "#/" + r;
  }, route);
  await pg.waitForSelector(ready);
  await pg.evaluate(() => window.scrollTo(0, 0));
  await pg.waitForTimeout(400); // the route's own entrance motion
}

/** PNG from Playwright → WebP encoded by Chrome's own canvas (same quality as the old Python tool). */
async function webp(conv: Page, png: Buffer): Promise<Buffer> {
  const b64 = await conv.evaluate(
    async ([data, q]) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext("2d")!.drawImage(img, 0, 0);
      const url = c.toDataURL("image/webp", q);
      if (!url.startsWith("data:image/webp")) throw new Error("this Chrome cannot encode WebP: " + url.slice(0, 30));
      return url.slice(url.indexOf(",") + 1);
    },
    [png.toString("base64"), QUALITY] as const
  );
  return Buffer.from(b64, "base64");
}

/**
 * The AVIF files the pages serve first (src/site/pieces.tsx, DemoImage), from the original PNG: full size, one phone screen wide, and for the
 * point of sale the part the hero shows on a phone (its right side, 0.62 wide for each 1 of height, as .producto__pantalla in sitio.css).
 * Full color resolution (4:4:4): with the usual half, small colored text blurs. Chrome can't encode AVIF; sharp comes with Next.js.
 */
async function avif(png: Buffer, name: string): Promise<number> {
  const { width, height } = await sharp(png).metadata();
  const write = (image: Sharp, file: string) =>
    image.avif({ quality: 65, effort: 4, chromaSubsampling: "4:4:4" }).toFile(path.join(OUTPUT, file + ".avif"));
  const { size } = await write(sharp(png), name);
  if (width > SMALL_WIDTH) await write(sharp(png).resize({ width: SMALL_WIDTH }), `${name}-${SMALL_WIDTH}`);
  if (name.startsWith("app-pos-")) {
    const crop = Math.round(height * 0.62);
    await write(sharp(png).extract({ left: width - crop, top: 0, width: crop, height }), name + "-phone");
  }
  return size;
}

/** The first card with a heading (who owes; a truck's stops) as a phone shows it: the wide screenshot is too small to read there. Its
    proportions are the ones of .captura--lista and .captura--ancha in sitio.css. */
async function cardOnPhone(pg: Page, name: string): Promise<void> {
  const list = pg.locator("#contenido .tarjeta").filter({ has: pg.locator(".tarjeta-cab") });
  await list.first().evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 90));
  const box = (await list.first().boundingBox())!;
  const png = await pg.screenshot({
    type: "png",
    clip: { x: box.x, y: box.y, width: box.width, height: box.width * 1.2 },
  });
  await sharp(png)
    .avif({ quality: 65, effort: 4, chromaSubsampling: "4:4:4" })
    .toFile(path.join(OUTPUT, name + "-phone.avif"));
}

type Hecha = { nombre: string; ancho: number; alto: number };

async function save(pg: Page, conv: Page, name: string, language: Lang, clip?: typeof RECORTE): Promise<Hecha> {
  const text = await pg.evaluate(() => document.body.innerText);
  const bad = FORBIDDEN.exec(text);
  assert.ok(!bad, `${name} shows text that names a real company: '${bad?.[0]}'`);
  if (language === "en") {
    const es = SPANISH.exec(text);
    assert.ok(
      !es,
      `${name} (English) shows Spanish text: '${es?.[0]}' — an untranslated string in the app (report it, don't patch it here)`
    );
  }
  const png = await pg.screenshot(clip ? { type: "png", clip } : { type: "png" });
  const data = await webp(conv, png);
  fs.writeFileSync(path.join(OUTPUT, name + ".webp"), data);
  const avifSize = await avif(png, name);
  const [width, height] = await conv.evaluate(async (d) => {
    const img = new Image();
    img.src = "data:image/webp;base64," + d;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, data.toString("base64"));
  console.log(
    `  ✓ ${name}.webp ${width}×${height} (${Math.round(data.length / 1024)} KB, AVIF ${Math.round(avifSize / 1024)} KB)`
  );
  return { nombre: name, ancho: width, alto: height };
}

function expectedTotal(language: Lang): string {
  const alt = JSON.parse(fs.readFileSync(path.join(DEMOS, "pos.json"), "utf8")).alt[language] as string;
  const m = /\$[\d,]+\.\d\d/.exec(alt);
  assert.ok(m, `venta/content/demos/pos.json alt.${language} names no total: ` + alt);
  return m[0];
}

/** The ticket's variants: rows 1, 3 and 5 of the English list; Spanish sorts the list differently, so it reuses the same variants
    (by data-v) and both languages show the same ticket and total. */
let chosen: string[] = [];

async function pos(pg: Page, language: Lang): Promise<void> {
  await go(pg, "pos", "#pos-resultados .renglon-var");
  if (language === "en") {
    const rows = pg.locator("#pos-resultados .renglon-var");
    chosen = [];
    for (const k of [0, 2, 4]) chosen.push((await rows.nth(k).getAttribute("data-v")) ?? "");
  }
  assert.ok(
    chosen.length === 3 && chosen.every(Boolean),
    "no variants chosen for the ticket (the English run goes first)"
  );
  for (const [k, boxes] of [
    [0, "12"],
    [1, "8"],
    [2, "6"],
  ] as const) {
    await pg.locator(`#pos-resultados .renglon-var[data-v="${chosen[k]}"]`).click();
    await pg.waitForSelector("#sv-agregar");
    for (const d of boxes) await pg.locator(`.modal .teclado button[data-k="${d}"]`).click();
    await pg.click("#sv-agregar");
    await pg.waitForSelector("#sv-agregar", { state: "detached" });
  }
  const n = await pg.locator("#pos-lineas .lt-fila").count();
  assert.equal(n, 3, `the ticket should have 3 lines, it has ${n}`);
  await pg.waitForSelector(".toast", { state: "detached", timeout: 15000 }); // the "Added" notices are gone
  await pg.evaluate(() => window.scrollTo(0, 0));
  const total = expectedTotal(language);
  const button = (await pg.locator("#pos-cobrar").innerText()).replace(/\s+/g, " ");
  assert.ok(
    button.includes(total),
    `the POS total (${language}) is not the one venta/content/demos/pos.json describes: expected ${total}, the charge button says '${button}'`
  );
}

function tomorrow(): string {
  const d = new Date(Date.now() + 864e5);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

async function run(url: string, nav: Browser, conv: Page): Promise<Hecha[]> {
  const done: Hecha[] = [];
  for (const language of ["en", "es"] as const) {
    for (const mobile of [false, true]) {
      const { ctx, pg, errores: errors, falso: fake } = await open(nav, language, mobile);
      await enter(pg, url, language);
      if (!mobile) {
        await pos(pg, language);
        done.push(await save(pg, conv, "app-pos-" + language, language));
        await go(pg, "entregas", "#contenido > *");
        done.push(await save(pg, conv, "app-deliveries-" + language, language, RECORTE));
        await go(pg, "pagos", "#contenido > *");
        done.push(await save(pg, conv, "app-payments-" + language, language, LISTA));
      } else {
        await go(pg, "entregas/chofer?fecha=" + tomorrow(), "#contenido > *");
        done.push(await save(pg, conv, "app-driver-" + language, language));
        await go(pg, "pagos", "#contenido > *");
        await cardOnPhone(pg, "app-payments-" + language);
        await go(pg, "entregas?fecha=" + tomorrow(), "#contenido > *");
        await cardOnPhone(pg, "app-deliveries-" + language);
      }
      assert.deepEqual(fake.externas, [], "requests outside the simulated server");
      assert.deepEqual(errors, [], "page errors");
      await ctx.close();
    }
  }
  return done;
}

/** The <img> of each demo carries width/height: they must be the real size of the file the tool just wrote. */
function updateDemos(done: Hecha[]): void {
  for (const f of fs.readdirSync(DEMOS).filter((n) => n.endsWith(".json"))) {
    const p = path.join(DEMOS, f);
    const d = JSON.parse(fs.readFileSync(p, "utf8"));
    const h = done.filter((x) => "/img/" + x.nombre + ".webp" === d.image?.en)[0];
    if (!h) continue;
    const es = done.filter((x) => "/img/" + x.nombre + ".webp" === d.image.es)[0];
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
  fs.mkdirSync(OUTPUT, { recursive: true });
  const { tmp, url } = buildNeutral();
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const conv = await (await nav.newContext()).newPage();
      const done = await run("file://" + url, nav, conv);
      assert.equal(done.length, 8, `expected 8 screenshots, made ${done.length}`);
      if (WRITE_DEMOS) updateDemos(done);
      console.log(`OK: ${done.length} screenshots in ${path.relative(process.cwd(), OUTPUT) || "."}`);
    } finally {
      await nav.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

await main();
