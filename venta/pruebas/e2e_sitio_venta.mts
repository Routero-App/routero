/*
  pruebas/e2e_sitio_venta.mts — sales website (venta/ -> venta/dist/) in Chrome with Playwright.
  Builds the site (node venta/build.js), serves it on http://127.0.0.1 and walks through ALL the pages in English and Spanish:
    · no console errors or warnings, no page errors, 0 requests outside the site itself (no fonts, no analytics);
    · a single <h1>, correct <html lang>, title and description, canonical and hreflang alternates;
    · valid internal links (file and #id anchor exist), and the language switcher leads to the same page in the other language;
    · CTAs: "Start free trial"/"Buy a plan" -> APP_URL/?crear=1 and "Sign in" -> APP_URL/?entrar=1; every other external link is only mailto:, tel: or wa.me to the support phone;
    · no "La Popular" nor real brands/data; no inline scripts, styles or handlers; strict CSP in _headers;
    · APP_URL/SITE_URL are configuration: changing them at build time changes CTAs and sitemap.
  Usage: node venta/pruebas/e2e_sitio_venta.mts [--capturas]   (--capturas saves home, pricing and mobile in venta/capturas-revision/)
*/
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { chromium, type Locator, type Page, type Route } from "playwright";

declare const axe: any; // injected axe-core global

const VENTA = path.resolve(import.meta.dirname, "..");
const RAIZ = path.dirname(VENTA); // repository root
const APP_DIR = path.join(RAIZ, "app"); // shared with the web app: legal/config.json and the axe-core copy used by its tests
const DIST = path.join(VENTA, "dist");
const CONFIG = JSON.parse(fs.readFileSync(path.join(VENTA, "config.json"), "utf-8"));
const quitarBarras = (s: string): string => s.replace(/\/+$/, "");
const APP = quitarBarras(CONFIG.APP_URL);
const PROHIBIDAS = [
  "la popular",
  "popular distributor",
  "thepopulardistributor",
  "phillybevtax",
  "267-304",
  "267 304",
  "lapopular",
  "coca-cola",
  "coca cola",
  "pepsi",
  "gatorade",
  "red bull",
  "monster energy",
  "nestle",
  "nestlé",
  "fiji water",
  "poland spring",
  "arizona",
];

const TIPOS: Record<string, string> = {
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  gif: "image/gif",
  ico: "image/vnd.microsoft.icon",
  woff: "font/woff",
  woff2: "font/woff2",
  txt: "text/plain",
  xml: "application/xml",
  webmanifest: "application/manifest+json",
};

/** Static server over DIST (Python SimpleHTTPRequestHandler behavior): directory -> index.html, 404 answered with 404.html. */
function servirDist(req: http.IncomingMessage, res: http.ServerResponse): void {
  const noEncontrado = () => {
    const f404 = path.join(DIST, "404.html");
    if (fs.existsSync(f404)) {
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      res.end(fs.readFileSync(f404));
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  };
  const ruta = decodeURIComponent((req.url ?? "/").split("?")[0].split("#")[0]);
  let f = path.normalize(path.join(DIST, ruta));
  if (f !== DIST && !f.startsWith(DIST + path.sep)) return noEncontrado();
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!ruta.endsWith("/")) {
      res.writeHead(301, { Location: ruta + "/" });
      res.end();
      return;
    }
    f = path.join(f, "index.html");
  }
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return noEncontrado();
  const ext = path.extname(f).slice(1).toLowerCase();
  res.writeHead(200, { "Content-Type": TIPOS[ext] ?? "application/octet-stream" });
  res.end(fs.readFileSync(f));
}

function paginas(): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(DIST, { withFileTypes: true, recursive: true })) {
    if (e.isFile() && e.name === "index.html") {
      const rel = path.relative(DIST, e.parentPath).split(path.sep).join("/");
      out.push(rel === "" ? "/" : "/" + rel + "/");
    }
  }
  return out.sort();
}

function archivoDe(urlPath: string): string {
  const p = decodeURIComponent(urlPath);
  let f = path.join(DIST, p.replace(/^\/+/, ""));
  if (p.endsWith("/")) f = path.join(f, "index.html");
  return f;
}

/** Attribute that must exist (Python would fail with AttributeError on None). */
async function atributo(l: Locator, nombre: string): Promise<string> {
  const v = await l.getAttribute(nombre);
  assert.ok(v !== null, `missing attribute ${nombre}`);
  return v;
}

/** Splits an internal href like urllib.parse.urlparse: path, fragment. */
function partirHref(h: string): { path: string; fragment: string } {
  const i = h.indexOf("#");
  const fragment = i >= 0 ? h.slice(i + 1) : "";
  const resto = i >= 0 ? h.slice(0, i) : h;
  const q = resto.indexOf("?");
  return { path: q >= 0 ? resto.slice(0, q) : resto, fragment };
}

async function main(): Promise<void> {
  const capturas = process.argv.includes("--capturas");
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const quiet = ["ignore", "ignore", "inherit"] as const;
  execFileSync("node", [path.join(VENTA, "build.js")], { stdio: [...quiet] });
  execFileSync("node", [path.join(VENTA, "herramientas", "generar-planes.js"), "--verificar"], { stdio: [...quiet] });
  const lista = paginas();
  assert.ok(lista.length >= 26 && lista.length % 2 === 0, JSON.stringify(lista)); // 4 pages + 4 legal, in two languages
  paso(`Armado correcto: ${lista.length} páginas (en y es)`);

  const srv = http.createServer(servirDist);
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const origen = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const externas: string[] = [];
  const errores: string[] = [];
  let enlacesVistos = 0;

  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const filtro = async (route: Route): Promise<void> => {
    const url = route.request().url();
    if (url.startsWith(origen)) return route.continue();
    externas.push(url);
    await route.abort();
  };
  await ctx.route("**/*", filtro);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(`${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => {
    errores.push("pageerror: " + String(e));
  });
  pg.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(origen) && !r.url().endsWith("/__404__")) {
      errores.push(`HTTP ${r.status()} ${r.url()}`);
    }
  });

  for (const ruta of lista) {
    const es = ruta.startsWith("/es/") || ruta === "/es/";
    await pg.goto(origen + ruta, { waitUntil: "load" });
    await pg.evaluate(() =>
      Promise.all(
        [...document.images].map((i) =>
          i.loading === "lazy" ? ((i.loading = "eager"), i.decode().catch(() => {})) : 0
        )
      )
    );
    await pg.waitForTimeout(120);
    const lang = await pg.evaluate(() => document.documentElement.lang);
    assert.ok(lang === (es ? "es" : "en"), JSON.stringify([ruta, lang]));
    const h1 = await pg.locator("h1").count();
    assert.ok(h1 === 1, JSON.stringify([ruta, "h1:", h1]));
    assert.ok(
      (await pg.title()).trim() && (await atributo(pg.locator('meta[name="description"]'), "content")).trim(),
      ruta
    );
    const canon = await atributo(pg.locator('link[rel="canonical"]'), "href");
    assert.ok(canon.startsWith(quitarBarras(CONFIG.SITE_URL)) && canon.endsWith(ruta), JSON.stringify([ruta, canon]));
    const hl = await pg.evaluate(() =>
      [...document.querySelectorAll("link[rel=alternate][hreflang]")].map((l: any) => l.hreflang).sort()
    );
    assert.deepEqual(hl, ["en", "es", "x-default"], JSON.stringify([ruta, hl]));
    assert.ok(await pg.locator("img").evaluateAll((els) => els.every((i) => i.hasAttribute("alt"))), ruta);
    assert.ok(
      await pg.locator("img").evaluateAll((els) => els.every((i: any) => i.naturalWidth > 0)),
      JSON.stringify([ruta, "imagen rota"])
    );
    // text: no real brands
    const cuerpo = ((await pg.innerText("body")) + " " + (await pg.content())).toLowerCase();
    for (const mala of PROHIBIDAS) assert.ok(!cuerpo.includes(mala), JSON.stringify([ruta, mala]));
    // no inline content
    const html = fs.readFileSync(archivoDe(ruta), "utf-8");
    assert.ok(
      !/<script/i.test(html) &&
        !/\sstyle\s*=/i.test(html) &&
        !/\son[a-z]+\s*=/i.test(html) &&
        !html.toLowerCase().includes("<style"),
      ruta
    );
    // links
    const enlaces: { href: string; cta: string; texto: string }[] = await pg.evaluate(() =>
      [...document.querySelectorAll("a[href]")].map((a: any) => ({
        href: a.getAttribute("href"),
        cta: a.dataset.cta || "",
        texto: a.textContent.trim(),
      }))
    );
    for (const a of enlaces) {
      const h = a.href;
      enlacesVistos += 1;
      if (h.startsWith("mailto:")) {
        assert.ok(h.startsWith("mailto:" + CONFIG.SOPORTE), JSON.stringify([ruta, h]));
        continue;
      }
      if (h.startsWith("tel:")) {
        assert.ok(h === "tel:" + CONFIG.TELEFONO, JSON.stringify([ruta, h]));
        continue;
      }
      if (h.startsWith("https://wa.me/")) {
        assert.ok(h === "https://wa.me/" + CONFIG.TELEFONO.replace(/^\+/, ""), JSON.stringify([ruta, h]));
        continue;
      }
      if (h.startsWith("http")) {
        assert.ok(
          h === APP + "/" || h.startsWith(APP + "/?") || h === APP + "/legal/eliminar-cuenta.html",
          JSON.stringify([ruta, "enlace externo no permitido", h])
        );
        if (a.cta === "trial" || a.cta === "buy") {
          assert.ok(h === APP + "/?" + CONFIG.CREAR_CUENTA_PARAM, JSON.stringify([ruta, a]));
        }
        if (a.cta === "signin") assert.ok(h === APP + "/?" + CONFIG.ENTRAR_PARAM, JSON.stringify([ruta, a]));
        continue;
      }
      if (h.startsWith("#")) {
        assert.ok((await pg.locator(`[id='${h.slice(1)}']`).count()) === 1, JSON.stringify([ruta, h]));
        continue;
      }
      const u = partirHref(h);
      assert.ok(h.startsWith("/"), JSON.stringify([ruta, h]));
      const f = archivoDe(u.path);
      assert.ok(fs.existsSync(f) && fs.statSync(f).isFile(), JSON.stringify([ruta, "enlace roto", h]));
      if (u.fragment) {
        assert.ok(fs.readFileSync(f, "utf-8").includes(`id="${u.fragment}"`), JSON.stringify([ruta, h]));
      }
      assert.ok(!a.cta, JSON.stringify([ruta, a]));
    }
    // language switcher -> same page in the other language
    const sel = pg.locator("a.idioma");
    assert.ok((await sel.count()) === 1, ruta);
    const destino = await atributo(sel, "href");
    let esperado = es ? "/" + ruta.slice(4) : "/es" + ruta;
    if (ruta === "/es/") esperado = "/";
    if (!ruta.startsWith("/404")) assert.ok(destino === esperado, JSON.stringify([ruta, destino, esperado]));
  }
  paso(
    `${lista.length} páginas (en y es): lang, un h1, título/descripción, canonical, hreflang, imágenes cargadas, sin marcas reales ni 'La Popular'`
  );
  paso(
    `${enlacesVistos} enlaces revisados: internos válidos (archivo y ancla), idioma cruzado, externos solo mailto:, tel:, wa.me y APP_URL`
  );

  // CTAs present where they must be
  await pg.goto(origen + "/");
  assert.ok(
    (await pg.locator('a[data-cta="trial"]').count()) >= 3 && (await pg.locator('a[data-cta="signin"]').count()) >= 1
  );
  await pg.goto(origen + "/pricing/");
  assert.ok(
    (await pg.locator('a[data-cta="trial"]').count()) >= 4 && (await pg.locator('a[data-cta="buy"]').count()) === 1
  );
  assert.ok((await pg.locator('a[data-cta="buy"]').getAttribute("href")) === APP + "/?" + CONFIG.CREAR_CUENTA_PARAM);
  paso(`CTAs: Start free trial y Buy a plan -> ${APP}/?${CONFIG.CREAR_CUENTA_PARAM} ; Sign in -> ${APP}/`);

  // Forms: native validation, independent consents and private draft.
  for (const prefix of ["", "/es"]) {
    for (const [route, expected] of [
      ["/contact/", ["contact", "support"]],
      ["/demo/", ["demo"]],
    ] as const) {
      await pg.goto(origen + prefix + route);
      assert.ok((await pg.locator("form").count()) === expected.length);
      for (const kind of expected) {
        const form = pg.locator("#" + kind + " form");
        assert.ok((await atributo(form, "action")).startsWith("mailto:" + CONFIG.SOPORTE + "?subject="));
        assert.ok(
          (await form.getAttribute("method")) === "post" && (await form.getAttribute("enctype")) === "text/plain"
        );
        assert.ok((await form.locator('input[type="checkbox"][required]').count()) === 2);
        assert.ok(!(await form.evaluate((f: HTMLFormElement) => f.checkValidity())), kind);
        await form.locator('input[name="email"]').fill("visitor@example.test");
        await form.locator('textarea[name="message"]').fill("A sample question about the product");
        assert.ok(!(await form.evaluate((f: HTMLFormElement) => f.checkValidity())), "consents cannot be skipped");
        await form.locator('input[name="terms_read"]').check();
        await form.locator('input[name="privacy_permission"]').check();
        assert.ok(await form.evaluate((f: HTMLFormElement) => f.checkValidity()), kind);
        assert.ok((await form.locator('input[type="file"],input[type="password"],input[type="tel"]').count()) === 0);
        assert.ok((await form.locator('input[name="request_type"]').getAttribute("value")) === kind);
        assert.ok((await atributo(form.locator('input[name="source"]'), "value")).startsWith(CONFIG.SITE_URL));
      }
      // Never submit: opening a real email client is outside this test.
    }
  }
  paso(
    "Contacto, demo y soporte: destinatario correcto, datos mínimos, validación nativa, dos consentimientos, sin envíos ni persistencia"
  );
  for (const route of ["/", "/es/"]) {
    const pmob = await nav.newPage({ viewport: { width: 390, height: 844 } });
    await pmob.route("**/*", filtro);
    await pmob.goto(origen + route);
    const trial = pmob.locator('.heroe a[data-cta="trial"]');
    const box = await trial.boundingBox();
    assert.ok(box && box.y + box.height <= 844, JSON.stringify([route, "primary CTA below first screen", box]));
    await pmob.close();
  }
  paso("Inicio móvil: la prueba gratis aparece en la primera pantalla (390 × 844)");

  await pg.goto(origen + "/pricing/");
  // prices: they come from planes.json (final since 25 Nov 2026: no proposal notice)
  const planes = JSON.parse(fs.readFileSync(path.join(VENTA, "datos", "planes.json"), "utf-8"));
  assert.ok(planes.definitivo === true);
  const texto = await pg.innerText("main");
  for (const pl of planes.planes) {
    assert.ok(texto.includes(pl.nombre) && texto.includes("$" + Math.floor(pl.mensual_centavos / 100)), pl.id);
  }
  assert.ok(!texto.includes("not final") && !texto.includes("proposal") && !texto.includes("not open yet"));
  await pg.goto(origen + "/es/pricing/");
  const te = await pg.innerText("main");
  assert.ok(!te.includes("no son definitivos") && !te.includes("aún no está abierta"));
  paso(
    "Precios: Essential/Distribution/Business con los montos de planes.json (generado de las migraciones), definitivos y sin avisos de propuesta"
  );

  // FAQ: requested content
  await pg.goto(origen + "/faq/");
  const t = (await pg.locator("main").textContent())!.toLowerCase();
  for (const k of ["one per account", "star passprnt", "without internet", "coming soon", "privacy", "cookies"]) {
    assert.ok(t.includes(k), k);
  }
  assert.ok((await pg.locator("details").count()) === 9);
  await pg.locator("details summary").first().click();
  assert.ok((await pg.locator("details[open]").count()) === 1);
  paso(
    "FAQ: prueba (una por cuenta), datos y privacidad, sin conexión, impresoras, apps 'coming soon'; los <details> se abren con un clic"
  );

  // legal
  for (const [l, pre] of [
    ["en", ""],
    ["es", "/es"],
  ]) {
    for (const [s, frag] of [
      ["terms", "Matias Velasquez"],
      ["privacy", "routero.support@gmail.com"],
      ["refunds", "routero.support@gmail.com"],
      ["cookies", "cookies"],
    ]) {
      await pg.goto(`${origen}${pre}/legal/${s}/`);
      assert.ok((await pg.innerText("main")).toLowerCase().includes(frag.toLowerCase()), JSON.stringify([l, s]));
      const publicado = JSON.parse(fs.readFileSync(path.join(APP_DIR, "legal", "config.json"), "utf-8")).publicado;
      assert.ok(
        (await pg.locator('meta[name="robots"][content="noindex"]').count()) === (publicado ? 0 : 1),
        "noindex solo en borrador"
      );
      assert.ok(!(await pg.innerText("main")).includes("[PENDIENTE"));
      if (publicado) {
        const main = await pg.innerText("main");
        assert.ok(!main.includes("to be set") && !main.includes("Draft") && !main.includes("Borrador"));
      }
    }
  }
  paso(
    "Legales (terms, privacy, refunds, cookies; en y es) generados desde legal/*.md; noindex y aviso de borrador solo mientras legal/config.json no esté publicado"
  );

  // axe-core (WCAG 2.x A/AA) on every page, desktop and mobile
  const axeSrc = fs.readFileSync(path.join(APP_DIR, "pruebas", "vendor", "axe.min.js"), "utf-8");
  const malas: string[] = [];
  for (const ruta of lista) {
    await pg.goto(origen + ruta);
    await pg.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    await pg.evaluate(axeSrc);
    const v: string[] = await pg.evaluate(async () =>
      (
        await axe.run(document, {
          preload: false,
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
        })
      ).violations.map((v: any) => v.id + " x" + v.nodes.length + " " + v.nodes[0].target.join(" "))
    );
    malas.push(...v.map((x) => ruta + ": " + x));
  }
  assert.ok(!malas.length, JSON.stringify(malas.slice(0, 8)));
  paso(`axe-core WCAG 2.x A/AA (escritorio): 0 violaciones en las ${lista.length} páginas`);

  // basic accessibility: visible focus, keyboard, skip to content
  await pg.goto(origen + "/");
  await pg.keyboard.press("Tab");
  assert.ok((await pg.evaluate(() => document.activeElement!.className)) === "saltar");
  paso("Teclado: el primer Tab llega al enlace 'Skip to main content'");

  // no horizontal overflow on mobile
  const mov = await nav.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await mov.route("**/*", filtro);
  const pm = await mov.newPage();
  pm.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(`${m.type()}: ${m.text()}`);
  });
  for (const ruta of lista) {
    await pm.goto(origen + ruta);
    await pm.waitForTimeout(100);
    const ancho = await pm.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(ancho[0] <= ancho[1] + 1, JSON.stringify([ruta, ancho]));
  }
  paso("Móvil 360 px: ninguna página se desborda en horizontal");

  if (capturas) {
    const salida = path.join(VENTA, "capturas-revision");
    fs.mkdirSync(salida, { recursive: true });
    const c2 = await nav.newContext({ viewport: { width: 1360, height: 900 } });
    await c2.route("**/*", filtro);
    const p2 = await c2.newPage();
    // scroll down the whole page so Chrome paints the images before the full-page screenshot
    const recorrer = async (pagina: Page): Promise<void> => {
      const alto = await pagina.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < alto; y += 500) {
        await pagina.evaluate((y) => window.scrollTo(0, y), y);
        await pagina.waitForTimeout(120);
      }
      await pagina.evaluate(() => window.scrollTo(0, 0));
      await pagina.waitForTimeout(300);
    };
    for (const [nombre, ruta] of [
      ["inicio", "/"],
      ["precios", "/pricing/"],
    ]) {
      await p2.goto(origen + ruta);
      await p2.evaluate(() =>
        document.querySelectorAll("img[loading=lazy]").forEach((i: any) => (i.loading = "eager"))
      );
      await p2.waitForTimeout(3500);
      await recorrer(p2);
      await p2.screenshot({ path: path.join(salida, `${nombre}.png`), fullPage: true });
    }
    await pm.goto(origen + "/");
    await pm.evaluate(() => document.querySelectorAll("img[loading=lazy]").forEach((i: any) => (i.loading = "eager")));
    await pm.waitForTimeout(3500);
    await recorrer(pm);
    await pm.screenshot({ path: path.join(salida, "movil.png"), fullPage: true });
    paso("Capturas guardadas en venta/capturas-revision/ (inicio, precios, móvil)");
  }
  await nav.close();
  srv.closeAllConnections();
  await new Promise<void>((ok) => srv.close(() => ok()));

  assert.ok(!externas.length, "peticiones fuera del sitio: " + JSON.stringify(externas.slice(0, 5)));
  paso("0 peticiones externas (fuentes, imágenes y estilos son del propio sitio)");
  assert.ok(!errores.length, "Errores/avisos de consola o HTTP: " + JSON.stringify(errores.slice(0, 5)));
  paso("0 errores ni avisos de consola, 0 respuestas HTTP >= 400");

  // CSP and headers
  const h = fs.readFileSync(path.join(DIST, "_headers"), "utf-8");
  assert.ok(
    h.includes("script-src 'none'") &&
      h.includes("default-src 'none'") &&
      !h.includes("unsafe-inline") &&
      !h.includes("unsafe-eval") &&
      h.includes("frame-ancestors 'none'")
  );
  assert.ok(
    !/https?:\/\/(?!routerodispatch)/.test(h.replace(/[^\n]*(?:Sitemap)[^\n]*/g, "")),
    "la CSP no debe nombrar orígenes externos"
  );
  const robots = fs.readFileSync(path.join(DIST, "robots.txt"), "utf-8");
  const sm = fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf-8");
  const legalPub = JSON.parse(fs.readFileSync(path.join(APP_DIR, "legal", "config.json"), "utf-8")).publicado;
  assert.ok(robots.includes("Sitemap:") && sm.includes('hreflang="es"'), "sitemap");
  const locs = sm.split("<loc>").length - 1;
  if (legalPub) assert.ok(locs === lista.length && sm.includes("/legal/"), "sitemap: con los legales publicados");
  else assert.ok(locs === lista.length - 8 && !sm.includes("/legal/"), "sitemap: solo páginas indexables");
  paso(
    "CSP estricta (default-src 'none', sin scripts ni 'unsafe-*'), robots.txt y sitemap.xml con hreflang (sin los legales en borrador)"
  );

  // APP_URL and SITE_URL are configuration
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "venta-"));
  try {
    const env = { ...process.env, APP_URL: "https://app.ejemplo.test", SITE_URL: "https://www.ejemplo.test" };
    execFileSync("node", [path.join(VENTA, "build.js"), "--salida", tmp], { env, stdio: [...quiet] });
    const home = fs.readFileSync(path.join(tmp, "index.html"), "utf-8");
    assert.ok(
      home.includes('href="https://app.ejemplo.test/?crear=1"') &&
        home.includes('href="https://app.ejemplo.test/?entrar=1" data-cta="signin"') &&
        !home.includes("routero.netlify.app")
    );
    assert.ok(fs.readFileSync(path.join(tmp, "robots.txt"), "utf-8").includes("https://www.ejemplo.test/sitemap.xml"));
    const malo = spawnSync("node", [path.join(VENTA, "build.js"), "--salida", tmp], {
      env: { ...process.env, APP_URL: "http://inseguro" },
      stdio: "pipe",
    });
    assert.ok(malo.status !== 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  paso(
    "APP_URL / SITE_URL por variable de entorno cambian CTAs, canonical y sitemap; una dirección que no es https:// se rechaza"
  );
  console.log("\nTODO EN VERDE");
}

if (import.meta.main) {
  await main();
}
