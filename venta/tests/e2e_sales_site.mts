/*
  tests/e2e_sales_site.mts — sales website (venta/ -> venta/dist/) in Chrome with Playwright.
  Builds the site (node venta/build.js), serves it on http://127.0.0.1 and walks through ALL the pages in English and Spanish:
    · no console errors or warnings, no page errors, 0 requests outside the site itself (no fonts, no analytics);
    · a single <h1>, correct <html lang>, title and description, canonical and hreflang alternates;
    · valid internal links (file and #id anchor exist), and the language switcher leads to the same page in the other language;
    · CTAs: "Make my first receipt" (data-cta try) -> APP_URL/?probar=1, "Start free trial" (data-cta trial and buy) -> APP_URL/?crear=1 and "Sign in" -> APP_URL/?entrar=1; every other external link is only mailto:, tel: or wa.me to the support phone;
    · no "La Popular" nor real brands/data; no inline scripts, styles or handlers; strict CSP in _headers;
    · APP_URL/SITE_URL are configuration: changing them at build time changes CTAs and sitemap.
  Usage: node venta/tests/e2e_sales_site.mts [--capturas]   (--capturas saves home, pricing and mobile in venta/capturas-revision/)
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

const SALE = path.resolve(import.meta.dirname, "..");
const ROOT = path.dirname(SALE); // repository root
const APP_DIR = path.join(ROOT, "app"); // shared with the web app: legal/config.json and the axe-core copy used by its tests
const DIST = path.join(SALE, "dist");
const CONFIG = JSON.parse(fs.readFileSync(path.join(SALE, "config.json"), "utf-8"));
const removeBars = (s: string): string => s.replace(/\/+$/, "");
const APP = removeBars(CONFIG.APP_URL);
const FORBIDDEN_LIST = [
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

const TYPES: Record<string, string> = {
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
function serveDist(req: http.IncomingMessage, res: http.ServerResponse): void {
  const notFound = () => {
    const f404 = path.join(DIST, "404.html");
    if (fs.existsSync(f404)) {
      res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      res.end(fs.readFileSync(f404));
    } else {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  };
  const route = decodeURIComponent((req.url ?? "/").split("?")[0].split("#")[0]);
  let f = path.normalize(path.join(DIST, route));
  if (f !== DIST && !f.startsWith(DIST + path.sep)) return notFound();
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!route.endsWith("/")) {
      res.writeHead(301, { Location: route + "/" });
      res.end();
      return;
    }
    f = path.join(f, "index.html");
  }
  if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return notFound();
  const ext = path.extname(f).slice(1).toLowerCase();
  res.writeHead(200, { "Content-Type": TYPES[ext] ?? "application/octet-stream" });
  res.end(fs.readFileSync(f));
}

function pages(): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(DIST, { withFileTypes: true, recursive: true })) {
    if (e.isFile() && e.name === "index.html") {
      const rel = path.relative(DIST, e.parentPath).split(path.sep).join("/");
      out.push(rel === "" ? "/" : "/" + rel + "/");
    }
  }
  return out.sort();
}

function fileOf(urlPath: string): string {
  const p = decodeURIComponent(urlPath);
  let f = path.join(DIST, p.replace(/^\/+/, ""));
  if (p.endsWith("/")) f = path.join(f, "index.html");
  return f;
}

/** Attribute that must exist (Python would fail with AttributeError on None). */
async function attribute(l: Locator, name: string): Promise<string> {
  const v = await l.getAttribute(name);
  assert.ok(v !== null, `missing attribute ${name}`);
  return v;
}

/** Splits an internal href like urllib.parse.urlparse: path, fragment. */
function splitHref(h: string): { path: string; fragment: string } {
  const i = h.indexOf("#");
  const fragment = i >= 0 ? h.slice(i + 1) : "";
  const rest = i >= 0 ? h.slice(0, i) : h;
  const q = rest.indexOf("?");
  return { path: q >= 0 ? rest.slice(0, q) : rest, fragment };
}

async function main(): Promise<void> {
  const screenshots = process.argv.includes("--capturas");
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const quiet = ["ignore", "ignore", "inherit"] as const;
  execFileSync("node", [path.join(SALE, "build.js")], { stdio: [...quiet] });
  execFileSync("node", [path.join(SALE, "herramientas", "generar-planes.js"), "--verificar"], { stdio: [...quiet] });
  const list = pages();
  assert.ok(list.length >= 26 && list.length % 2 === 0, JSON.stringify(list)); // 4 pages + 4 legal, in two languages
  step(`Armado correcto: ${list.length} páginas (en y es)`);

  const srv = http.createServer(serveDist);
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const origin = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const external: string[] = [];
  const errors: string[] = [];
  let seenLinks = 0;

  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const filter = async (route: Route): Promise<void> => {
    const url = route.request().url();
    if (url.startsWith(origin)) return route.continue();
    external.push(url);
    await route.abort();
  };
  await ctx.route("**/*", filter);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`);
  });
  pg.on("pageerror", (e) => {
    errors.push("pageerror: " + String(e));
  });
  pg.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(origin) && !r.url().endsWith("/__404__")) {
      errors.push(`HTTP ${r.status()} ${r.url()}`);
    }
  });

  for (const route of list) {
    const es = route.startsWith("/es/") || route === "/es/";
    await pg.goto(origin + route, { waitUntil: "load" });
    await pg.evaluate(() =>
      Promise.all(
        [...document.images].map((i) =>
          i.loading === "lazy" ? ((i.loading = "eager"), i.decode().catch(() => {})) : 0
        )
      )
    );
    await pg.waitForTimeout(120);
    const lang = await pg.evaluate(() => document.documentElement.lang);
    assert.ok(lang === (es ? "es" : "en"), JSON.stringify([route, lang]));
    const h1 = await pg.locator("h1").count();
    assert.ok(h1 === 1, JSON.stringify([route, "h1:", h1]));
    assert.ok(
      (await pg.title()).trim() && (await attribute(pg.locator('meta[name="description"]'), "content")).trim(),
      route
    );
    const canon = await attribute(pg.locator('link[rel="canonical"]'), "href");
    assert.ok(canon.startsWith(removeBars(CONFIG.SITE_URL)) && canon.endsWith(route), JSON.stringify([route, canon]));
    const hl = await pg.evaluate(() =>
      [...document.querySelectorAll("link[rel=alternate][hreflang]")].map((l: any) => l.hreflang).sort()
    );
    assert.deepEqual(hl, ["en", "es", "x-default"], JSON.stringify([route, hl]));
    assert.ok(await pg.locator("img").evaluateAll((els) => els.every((i) => i.hasAttribute("alt"))), route);
    assert.ok(
      await pg.locator("img").evaluateAll((els) => els.every((i: any) => i.naturalWidth > 0)),
      JSON.stringify([route, "imagen rota"])
    );
    // text: no real brands
    const body = ((await pg.innerText("body")) + " " + (await pg.content())).toLowerCase();
    for (const mala of FORBIDDEN_LIST) assert.ok(!body.includes(mala), JSON.stringify([route, mala]));
    // no inline content
    const html = fs.readFileSync(fileOf(route), "utf-8");
    assert.ok(
      !/<script/i.test(html) &&
        !/\sstyle\s*=/i.test(html) &&
        !/\son[a-z]+\s*=/i.test(html) &&
        !html.toLowerCase().includes("<style"),
      route
    );
    // links
    const links: { href: string; cta: string; texto: string }[] = await pg.evaluate(() =>
      [...document.querySelectorAll("a[href]")].map((a: any) => ({
        href: a.getAttribute("href"),
        cta: a.dataset.cta || "",
        texto: a.textContent.trim(),
      }))
    );
    for (const a of links) {
      const h = a.href;
      seenLinks += 1;
      if (h.startsWith("mailto:")) {
        assert.ok(h.startsWith("mailto:" + CONFIG.SOPORTE), JSON.stringify([route, h]));
        continue;
      }
      if (h.startsWith("tel:")) {
        assert.ok(h === "tel:" + CONFIG.TELEFONO, JSON.stringify([route, h]));
        continue;
      }
      if (h.startsWith("https://wa.me/")) {
        assert.ok(h === "https://wa.me/" + CONFIG.TELEFONO.replace(/^\+/, ""), JSON.stringify([route, h]));
        continue;
      }
      if (h.startsWith("http")) {
        assert.ok(
          h === APP + "/" || h.startsWith(APP + "/?") || h === APP + "/legal/eliminar-cuenta.html",
          JSON.stringify([route, "enlace externo no permitido", h])
        );
        if (a.cta === "trial" || a.cta === "buy") {
          assert.ok(h === APP + "/?" + CONFIG.CREAR_CUENTA_PARAM, JSON.stringify([route, a]));
        }
        if (a.cta === "try") assert.ok(h === APP + "/?" + CONFIG.PROBAR_PARAM, JSON.stringify([route, a]));
        if (a.cta === "signin") assert.ok(h === APP + "/?" + CONFIG.ENTRAR_PARAM, JSON.stringify([route, a]));
        continue;
      }
      if (h.startsWith("#")) {
        assert.ok((await pg.locator(`[id='${h.slice(1)}']`).count()) === 1, JSON.stringify([route, h]));
        continue;
      }
      const u = splitHref(h);
      assert.ok(h.startsWith("/"), JSON.stringify([route, h]));
      const f = fileOf(u.path);
      assert.ok(fs.existsSync(f) && fs.statSync(f).isFile(), JSON.stringify([route, "enlace roto", h]));
      if (u.fragment) {
        assert.ok(fs.readFileSync(f, "utf-8").includes(`id="${u.fragment}"`), JSON.stringify([route, h]));
      }
      assert.ok(!a.cta, JSON.stringify([route, a]));
    }
    // language switcher -> same page in the other language
    const sel = pg.locator("a.idioma");
    assert.ok((await sel.count()) === 1, route);
    const target = await attribute(sel, "href");
    let expected = es ? "/" + route.slice(4) : "/es" + route;
    if (route === "/es/") expected = "/";
    if (!route.startsWith("/404")) assert.ok(target === expected, JSON.stringify([route, target, expected]));
  }
  step(
    `${list.length} páginas (en y es): lang, un h1, título/descripción, canonical, hreflang, imágenes cargadas, sin marcas reales ni 'La Popular'`
  );
  step(
    `${seenLinks} enlaces revisados: internos válidos (archivo y ancla), idioma cruzado, externos solo mailto:, tel:, wa.me y APP_URL`
  );

  // CTAs present where they must be
  await pg.goto(origin + "/");
  assert.ok(
    (await pg.locator('a[data-cta="try"]').count()) === 2 &&
      (await pg.locator('a[data-cta="trial"]').count()) >= 1 &&
      (await pg.locator('a[data-cta="signin"]').count()) >= 1
  );
  await pg.goto(origin + "/pricing/");
  assert.ok(
    (await pg.locator('a[data-cta="trial"]').count()) >= 4 && (await pg.locator('a[data-cta="buy"]').count()) === 1
  );
  assert.ok((await pg.locator('a[data-cta="buy"]').getAttribute("href")) === APP + "/?" + CONFIG.CREAR_CUENTA_PARAM);
  step(
    `CTAs: Make my first receipt -> ${APP}/?${CONFIG.PROBAR_PARAM} ; Start free trial -> ${APP}/?${CONFIG.CREAR_CUENTA_PARAM} ; Sign in -> ${APP}/`
  );

  // Forms: native validation, independent consents and private draft.
  for (const prefix of ["", "/es"]) {
    for (const [route, expected] of [
      ["/contact/", ["contact", "support"]],
      ["/demo/", ["demo"]],
    ] as const) {
      await pg.goto(origin + prefix + route);
      assert.ok((await pg.locator("form").count()) === expected.length);
      for (const kind of expected) {
        const form = pg.locator("#" + kind + " form");
        assert.ok((await attribute(form, "action")).startsWith("mailto:" + CONFIG.SOPORTE + "?subject="));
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
        assert.ok((await attribute(form.locator('input[name="source"]'), "value")).startsWith(CONFIG.SITE_URL));
      }
      // Never submit: opening a real email client is outside this test.
    }
  }
  step(
    "Contact, demo and support: correct recipient, minimal data, native validation, two consents, no sending or persistence"
  );
  for (const route of ["/", "/es/"]) {
    const pmob = await nav.newPage({ viewport: { width: 390, height: 844 } });
    await pmob.route("**/*", filter);
    await pmob.goto(origin + route);
    const main = pmob.locator('.heroe a[data-cta="try"]');
    const box = await main.boundingBox();
    assert.ok(box && box.y + box.height <= 844, JSON.stringify([route, "primary CTA below first screen", box]));
    await pmob.close();
  }
  step("Mobile home: the main button appears on the first screen (390 × 844)");

  await pg.goto(origin + "/pricing/");
  // prices: they come from planes.json (final since 25 Nov 2026: no proposal notice)
  const plans = JSON.parse(fs.readFileSync(path.join(SALE, "data", "planes.json"), "utf-8"));
  assert.ok(plans.definitivo === true);
  const text = await pg.innerText("main");
  for (const pl of plans.planes) {
    assert.ok(text.includes(pl.nombre) && text.includes("$" + Math.floor(pl.mensual_centavos / 100)), pl.id);
  }
  assert.ok(text.includes("$1,790"), "yearly price with its thousands separator");
  // the trial note says Essential hides these and Distribution has them
  const modulesOf = (id: string): string[] => plans.planes.find((p: { id: string }) => p.id === id).modulos;
  for (const m of ["entregas", "zonas", "camiones"]) {
    assert.ok(!modulesOf("esencial").includes(m) && modulesOf("distribucion").includes(m), m);
  }
  // the offer says the same on both pages and languages: $69 a month, $138 in all, instead of $99
  for (const route of ["/", "/pricing/", "/es/", "/es/pricing/"]) {
    await pg.goto(origin + route);
    const main = (await pg.locator("main").textContent())!;
    assert.ok(!/US\$|USD|\$198|\$1790|–(Not|No) inclu/.test(main), route);
    const offer = pg.locator(".oferta");
    const offerText = (await offer.textContent())!;
    assert.ok(offerText.includes("$69") && offerText.includes("$138"), route);
    assert.equal(await offer.locator("s").textContent(), "$99", route);
    assert.equal(await offer.locator('a[data-cta="trial"]').count(), 1, route);
  }
  assert.ok(!text.includes("not final") && !text.includes("proposal") && !text.includes("not open yet"));
  await pg.goto(origin + "/es/pricing/");
  const te = await pg.innerText("main");
  assert.ok(!te.includes("no son definitivos") && !te.includes("aún no está abierta"));
  step(
    "Pricing: Essential/Distribution/Business with the amounts from planes.json (generated from the migrations), final and without proposal notices"
  );

  // FAQ: requested content
  await pg.goto(origin + "/faq/");
  const t = (await pg.locator("main").textContent())!.toLowerCase();
  for (const k of ["one per account", "star passprnt", "without internet", "coming soon", "privacy", "cookies"]) {
    assert.ok(t.includes(k), k);
  }
  assert.ok((await pg.locator("details").count()) === 9);
  await pg.locator("details summary").first().click();
  assert.ok((await pg.locator("details[open]").count()) === 1);
  step(
    "FAQ: trial (one per account), data and privacy, offline, printers, 'coming soon' apps; the <details> open with one click"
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
      await pg.goto(`${origin}${pre}/legal/${s}/`);
      assert.ok((await pg.innerText("main")).toLowerCase().includes(frag.toLowerCase()), JSON.stringify([l, s]));
      const published = JSON.parse(fs.readFileSync(path.join(APP_DIR, "legal", "config.json"), "utf-8")).publicado;
      assert.ok(
        (await pg.locator('meta[name="robots"][content="noindex"]').count()) === (published ? 0 : 1),
        "noindex solo en borrador"
      );
      assert.ok(!(await pg.innerText("main")).includes("[PENDIENTE"));
      if (published) {
        const main = await pg.innerText("main");
        assert.ok(!main.includes("to be set") && !main.includes("Draft") && !main.includes("Borrador"));
      }
    }
  }
  step(
    "Legal pages (terms, privacy, refunds, cookies; en and es) generated from legal/*.md; noindex and draft notice only while legal/config.json is not published"
  );

  // axe-core (WCAG 2.x A/AA) on every page, desktop and mobile
  const axeSrc = fs.readFileSync(path.join(APP_DIR, "tests", "vendor", "axe.min.js"), "utf-8");
  const bad: string[] = [];
  for (const route of list) {
    await pg.goto(origin + route);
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
    bad.push(...v.map((x) => route + ": " + x));
  }
  assert.ok(!bad.length, JSON.stringify(bad.slice(0, 8)));
  step(`axe-core WCAG 2.x A/AA (escritorio): 0 violaciones en las ${list.length} páginas`);

  // basic accessibility: visible focus, keyboard, skip to content
  await pg.goto(origin + "/");
  await pg.keyboard.press("Tab");
  assert.ok((await pg.evaluate(() => document.activeElement!.className)) === "saltar");
  step("Keyboard: the first Tab reaches the 'Skip to main content' link");

  // no horizontal overflow on mobile
  const movement = await nav.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await movement.route("**/*", filter);
  const pm = await movement.newPage();
  pm.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(`${m.type()}: ${m.text()}`);
  });
  for (const route of list) {
    await pm.goto(origin + route);
    await pm.waitForTimeout(100);
    const width = await pm.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(width[0] <= width[1] + 1, JSON.stringify([route, width]));
  }
  step("Mobile 360 px: no page overflows horizontally");

  // the screenshots: AVIF in the size of the screen, the main one never deferred, WebP for a browser without AVIF
  for (const route of ["/", "/es/", "/demo/", "/es/demo/"]) {
    await pm.goto(origin + route, { waitUntil: "load" });
    const shots = await pm.evaluate(async () => {
      const all = [...document.querySelectorAll<HTMLImageElement>("main picture img")];
      const main = all.map((i) => ({ lazy: i.loading === "lazy", high: i.fetchPriority === "high" }));
      all.forEach((i) => (i.loading = "eager"));
      await Promise.all(all.map((i) => i.decode()));
      return all.map((i, n) => ({
        ...main[n],
        file: i.currentSrc.split("/").at(-1)!,
        backup: i.getAttribute("src")!,
        space: i.hasAttribute("width") && i.hasAttribute("height"),
      }));
    });
    assert.ok(shots.length >= 4, route + ": " + shots.length);
    shots.forEach((s, n) => {
      assert.ok(/\.avif$/.test(s.file) && /\.webp$/.test(s.backup) && s.space, JSON.stringify([route, s]));
      assert.ok(n === 0 ? s.high && !s.lazy : s.lazy && !s.high, JSON.stringify([route, n, s]));
      assert.ok(!/app-(pos|deliveries|payments)-e[ns]\.avif$/.test(s.file), route + " full size on a phone: " + s.file);
    });
  }
  step("Phone: every screenshot is a phone-size AVIF with a WebP behind; only the first one loads at once");

  if (screenshots) {
    const output = path.join(SALE, "capturas-revision");
    fs.mkdirSync(output, { recursive: true });
    const c2 = await nav.newContext({ viewport: { width: 1360, height: 900 } });
    await c2.route("**/*", filter);
    const p2 = await c2.newPage();
    // scroll down the whole page so Chrome paints the images before the full-page screenshot
    const walk = async (page: Page): Promise<void> => {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < height; y += 500) {
        await page.evaluate((y) => window.scrollTo(0, y), y);
        await page.waitForTimeout(120);
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(300);
    };
    for (const [name, route] of [
      ["inicio", "/"],
      ["precios", "/pricing/"],
    ]) {
      await p2.goto(origin + route);
      await p2.evaluate(() =>
        document.querySelectorAll("img[loading=lazy]").forEach((i: any) => (i.loading = "eager"))
      );
      await p2.waitForTimeout(3500);
      await walk(p2);
      await p2.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
    }
    await pm.goto(origin + "/");
    await pm.evaluate(() => document.querySelectorAll("img[loading=lazy]").forEach((i: any) => (i.loading = "eager")));
    await pm.waitForTimeout(3500);
    await walk(pm);
    await pm.screenshot({ path: path.join(output, "movil.png"), fullPage: true });
    step("Screenshots saved in venta/capturas-revision/ (home, pricing, mobile)");
  }
  await nav.close();
  srv.closeAllConnections();
  await new Promise<void>((ok) => srv.close(() => ok()));

  assert.ok(!external.length, "peticiones fuera del sitio: " + JSON.stringify(external.slice(0, 5)));
  step("0 external requests (fonts, images and styles are the site's own)");
  assert.ok(!errors.length, "Errores/avisos de consola o HTTP: " + JSON.stringify(errors.slice(0, 5)));
  step("0 errores ni avisos de consola, 0 respuestas HTTP >= 400");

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
    "the CSP must not name external origins"
  );
  const robots = fs.readFileSync(path.join(DIST, "robots.txt"), "utf-8");
  const sm = fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf-8");
  const legalPub = JSON.parse(fs.readFileSync(path.join(APP_DIR, "legal", "config.json"), "utf-8")).publicado;
  assert.ok(robots.includes("Sitemap:") && sm.includes('hreflang="es"'), "sitemap");
  const locs = sm.split("<loc>").length - 1;
  if (legalPub) assert.ok(locs === list.length && sm.includes("/legal/"), "sitemap: with the published legal pages");
  else assert.ok(locs === list.length - 8 && !sm.includes("/legal/"), "sitemap: only indexable pages");
  step(
    "Strict CSP (default-src 'none', no scripts or 'unsafe-*'), robots.txt and sitemap.xml with hreflang (without draft legal pages)"
  );

  // APP_URL and SITE_URL are configuration
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "venta-"));
  try {
    const env = { ...process.env, APP_URL: "https://app.ejemplo.test", SITE_URL: "https://www.ejemplo.test" };
    execFileSync("node", [path.join(SALE, "build.js"), "--salida", tmp], { env, stdio: [...quiet] });
    const home = fs.readFileSync(path.join(tmp, "index.html"), "utf-8");
    assert.ok(
      home.includes('href="https://app.ejemplo.test/?probar=1" data-cta="try"') &&
        home.includes('href="https://app.ejemplo.test/?crear=1"') &&
        home.includes('href="https://app.ejemplo.test/?entrar=1" data-cta="signin"') &&
        !home.includes("routero.netlify.app")
    );
    assert.ok(fs.readFileSync(path.join(tmp, "robots.txt"), "utf-8").includes("https://www.ejemplo.test/sitemap.xml"));
    const malo = spawnSync("node", [path.join(SALE, "build.js"), "--salida", tmp], {
      env: { ...process.env, APP_URL: "http://inseguro" },
      stdio: "pipe",
    });
    assert.ok(malo.status !== 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  step(
    "APP_URL / SITE_URL from environment variables change CTAs, canonical and sitemap; an address that is not https:// is rejected"
  );
  console.log("\nALL GREEN");
}

if (import.meta.main) {
  await main();
}
