/*
  Packaging test (build.js → dist/).

  Usage:  node pruebas/prueba_build.mts

  1. Runs `node build.js`.
  2. Checks dist/index.html without opening it: it weighs < 2 MB, carries the header with the version, has no <script src>, <link href>,
     <img src> … pointing to files or http, has no manifest and disables the service worker.
  3. Opens it through file:// in Chrome (Playwright) at 1194×834: the app starts, the sidebar is visible, EVERY menu section is visited
     (the title changes and content appears), and the browser requests no file apart from dist/index.html (neither local nor from the
     internet). 0 console errors.
  4. Checks dist/sitio/: index.html, sw.js, manifest and everything index.html asks for are there.
  Prints ✓/✗ and exits with a code != 0 if anything fails.
*/
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import { IDIOMA_ES } from "./idioma_es.mts";
import { rutaIndex } from "./ayuda_pagina.mts";
import { servidorEstatico } from "./ayuda_servidor.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the invented catalog as fixture (pruebas/datos-prueba/)

const ROOT = path.resolve(import.meta.dirname, "..");
const DIST = path.join(ROOT, "dist", "index.html");
const SITE = path.join(ROOT, "dist", "sitio");
const SCREENSHOTS = path.join(ROOT, "pruebas", "capturas");
fs.mkdirSync(SCREENSHOTS, { recursive: true });

let ok = 0;
let bad = 0;

function check(name: string, condition: unknown, detail: unknown = ""): void {
  if (condition) {
    ok++;
    console.log("✓ " + name);
  } else {
    bad++;
    console.log(
      "✗ " + name + (detail ? "\n    → " + (typeof detail === "string" ? detail : JSON.stringify(detail)) : "")
    );
  }
}

/** src/href of tags that load resources, looking only at the markup (the content of <script> and <style> is removed). */
function resourceAttributes(html: string): [string[], string] {
  let marked = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>");
  marked = marked.replace(/(<style\b[^>]*>)[\s\S]*?<\/style>/gi, "$1</style>");
  const output: string[] = [];
  for (const label of marked.match(/<(?:script|link|img|iframe|source|audio|video|embed|object)\b[^>]*>/gi) ?? []) {
    for (const m of label.matchAll(/\s(src|href|data)\s*=\s*["']([^"']*)["']/gi)) {
      if (!m[2].startsWith("data:")) output.push(label.slice(0, 120));
    }
  }
  return [output, marked];
}

/** Serves dist/sitio over http://localhost (like a hosting) and checks that the app starts, that the service worker installs (it stores
    all its FILES) and that, without network, the app opens again from the stored copy. */
async function tryHttpSite(): Promise<void> {
  const { url: base, cerrar: close } = await servidorEstatico(SITE);
  const url = base + "index.html";
  const errors: string[] = [];
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
      await ctx.addInitScript(
        SEMILLA_REAL +
          IDIOMA_ES +
          "window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;"
      );
      await rutasFotos(ctx);
      const pg = await ctx.newPage();
      pg.on("console", (m) => {
        if (m.type() === "error") errors.push(`consola: ${m.text()}`);
      });
      pg.on("pageerror", (e) => errors.push(`error de página: ${e.message}`));
      await pg.goto(url);
      await pg.waitForSelector("body.listo", { timeout: 15000 });
      check("dist/sitio servido por http arranca", true);
      const active = await pg.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active));
      check("dist/sitio: service worker instalado y activo", active);
      await ctx.setOffline(true);
      await pg.reload();
      let offline: boolean;
      try {
        await pg.waitForSelector("body.listo", { timeout: 15000 });
        offline = true;
      } catch {
        offline = false;
      }
      check("dist/sitio: sin internet la app vuelve a abrir (copia del service worker)", offline);
      check("dist/sitio: 0 errores de consola", !errors.length, errors.slice(0, 10).join("\n    "));
    } finally {
      await nav.close();
    }
  } finally {
    await close();
  }
}

/** Every file under `carpeta`, as [directory, name] pairs (os.walk). */
function files(folder: string): [string, string][] {
  return fs
    .readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => [e.parentPath, e.name]);
}

async function main(): Promise<void> {
  // 1. build
  const r = spawnSync("node", ["build.js"], { cwd: ROOT, encoding: "utf8" });
  console.log(r.stdout.trim());
  if (r.stderr.trim()) console.log(r.stderr.trim());
  check("node build.js termina sin error", r.status === 0, r.stderr);
  if (!fs.existsSync(DIST)) {
    console.log("No se generó dist/index.html");
    process.exit(1);
  }

  // 2. static review
  const html = fs.readFileSync(DIST, "utf8");
  const size = fs.statSync(DIST).size;
  check(`dist/index.html pesa ${(size / 1024).toFixed(0)} KB (< 2 MB)`, size < 2 * 1024 * 1024);
  check(
    "empieza con <!DOCTYPE html> y trae cabecera con versión y fecha de build",
    html.startsWith("<!DOCTYPE html>") && /<!-- La Popular · Ventas — versión [^ ]+ — build \d{4}-\d\d-\d\d/.test(html)
  );
  const [leftovers, marked] = resourceAttributes(html);
  check("ninguna referencia a archivos locales o de internet en src/href", !leftovers.length, leftovers.slice(0, 5));
  check('sin <link rel="manifest">', !/<link[^>]+rel=["']?manifest/i.test(marked));
  check(
    "service worker desactivado (window.LP_SIN_SW = true antes de los scripts)",
    marked.indexOf("<script>") >= 0 && html.indexOf("window.LP_SIN_SW = true") < html.indexOf("/* js/")
  );
  const remoteCss = [...html.matchAll(/url\(\s*["']?(?!data:|#)([^"')]+)/g)].map((m) => m[1]);
  check("CSS sin url() a archivos", !remoteCss.length, remoteCss.slice(0, 5));
  const index = fs.readFileSync(rutaIndex(), "utf8");
  const nScripts = (index.match(/<script\b[^>]*\bsrc=/gi) ?? []).length;
  const nInline = (html.match(/<script>\/\* [^*]+ \*\//g) ?? []).length;
  check(
    `los ${nScripts} <script src> de index.html están en línea y en el mismo orden`,
    nScripts === nInline &&
      JSON.stringify([...index.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)/gi)].map((m) => m[1])) ===
        JSON.stringify([...html.matchAll(/<script>\/\* ([^*]+?) \*\//g)].map((m) => m[1])),
    [nScripts, nInline]
  );

  // 3. open in Chrome
  const errors: string[] = [];
  const orders: string[] = [];
  {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
      await ctx.addInitScript(
        SEMILLA_REAL +
          IDIOMA_ES +
          "window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;"
      );
      await rutasFotos(ctx);
      const pg = await ctx.newPage();
      pg.on("console", (m) => {
        if (m.type() === "error") errors.push(`consola ${m.type()}: ${m.text()}`);
      });
      pg.on("pageerror", (e) => errors.push(`error de página: ${e.message}`));
      pg.on("request", (rq) => orders.push(rq.url()));
      const url = "file://" + DIST;
      await pg.goto(url);
      let started: boolean;
      try {
        await pg.waitForSelector("body.listo", { timeout: 15000 });
        started = true;
      } catch (e) {
        started = false;
        errors.push(`no arrancó: ${e}`);
      }
      check("la app arranca (body.listo)", started);
      check("barra lateral visible", await pg.locator("#barra").isVisible());

      const links = pg.locator("#nav-lateral a, #nav-lateral button");
      const n = await links.count();
      check(`menú lateral con ${n} secciones (SPEC: 9)`, n >= 9);
      for (let i = 0; i < n; i++) {
        const el = links.nth(i);
        if (!(await el.isVisible()) && (await pg.locator("#btn-mostrar-barra").isVisible())) {
          await pg.click("#btn-mostrar-barra");
          await pg.waitForTimeout(300);
        }
        const text = (await el.innerText()).trim().split("\n")[0];
        await el.click();
        await pg.waitForTimeout(300);
        const title = (await pg.locator("#titulo").innerText()).trim();
        const hasContent = await pg.evaluate(() => document.getElementById("contenido")!.innerText.trim().length > 0);
        const active = await pg.evaluate((i) => {
          const e = document.querySelectorAll("#nav-lateral a, #nav-lateral button")[i];
          return e.classList.contains("activo") || e.getAttribute("aria-current") === "page";
        }, i);
        await pg.screenshot({
          path: path.join(
            SCREENSHOTS,
            `build-${String(i + 1).padStart(2, "0")}-${
              text
                .toLowerCase()
                .replace(/[^\p{L}\p{N}_]+/gu, "-")
                .replace(/^-+|-+$/g, "") || "x"
            }.png`
          ),
        });
        check(
          `sección «${text}»: título «${title}», con contenido${active ? ", marcada activa" : ""}`,
          !!title && hasContent
        );
      }
      // reload: it still starts from file://
      await pg.reload();
      await pg.waitForSelector("body.listo", { timeout: 15000 });
      check("recarga sin problemas", true);
      // on file:// Chrome does not even allow service workers (SecurityError) → counts as 0
      const sw = await pg.evaluate(() => {
        try {
          return navigator.serviceWorker
            ? navigator.serviceWorker.getRegistrations().then(
                (r) => r.length,
                () => 0
              )
            : 0;
        } catch (e) {
          return 0;
        }
      });
      check("ningún service worker registrado", sw === 0, sw);

      const external = orders.filter(
        (u) =>
          !(
            u.startsWith("data:") ||
            u.startsWith("blob:") ||
            u.startsWith("about:") ||
            u.split("#")[0].split("?")[0] === url
          )
      );
      check(
        `el navegador no pidió ningún otro archivo (${orders.length} pedidos en total)`,
        !external.length,
        external.slice(0, 5)
      );
      check("0 errores de consola", !errors.length, errors.slice(0, 10).join("\n    "));
    } finally {
      await nav.close();
    }
  }

  // 4. dist/sitio (compiled: the individual sources are bundled into hashed files, so the check runs on the BUILT index.html)
  const missingOnes = ["index.html", "sw.js", "manifest.webmanifest"].filter((f) => !fs.existsSync(path.join(SITE, f)));
  const siteIndex = !missingOnes.length ? fs.readFileSync(path.join(SITE, "index.html"), "utf8") : "";
  for (const m of siteIndex.matchAll(/\b(?:src|href)=["']([^"'#?]+)/g)) {
    const ref = m[1];
    if (!/^[a-z]+:|^\/\//.test(ref) && !fs.existsSync(path.join(SITE, ref))) missingOnes.push(ref);
  }
  check(
    "dist/sitio/ tiene index.html, sw.js, manifest y todo lo que pide su index.html",
    !missingOnes.length,
    missingOnes
  );
  const robots = fs.existsSync(path.join(SITE, "robots.txt"))
    ? fs.readFileSync(path.join(SITE, "robots.txt"), "utf8")
    : "";
  check(
    "dist/sitio/robots.txt keeps the app out of search engines (only the sales site is indexed)",
    /^User-agent: \*\s+Disallow: \/\s*$/.test(robots),
    robots
  );
  const scripts = [...siteIndex.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)/g)].map((m) => m[1]);
  check(
    `dist/sitio/index.html carga 3 archivos compilados con hash en el mismo orden (cabecera, splash, app) en lugar de los ${nScripts} de index.html`,
    JSON.stringify(scripts.map((x) => x.replace(/\.[0-9a-f]{10}\.js$/, ""))) ===
      JSON.stringify(["js/cabecera", "js/splash", "js/app"]),
    scripts
  );
  const all = files(SITE);
  const looseOnes = all
    .filter(
      ([d, f]) =>
        ["js", "css"].includes(path.relative(SITE, d).split(path.sep)[0]) &&
        !/^[a-z0-9-]+\.[0-9a-f]{10}\.(js|css)$/.test(f) &&
        f !== "SUPABASE-LICENSE.txt"
    )
    .map(([d, f]) => path.relative(SITE, path.join(d, f)));
  check(
    "dist/sitio sin archivos fuente sueltos en js/ ni css/ (ni source maps)",
    !looseOnes.length && !all.some(([, f]) => f.endsWith(".map")),
    looseOnes.slice(0, 5)
  );

  await tryHttpSite();

  console.log(`\n${ok} ✓   ${bad} ✗`);
  process.exit(bad ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
