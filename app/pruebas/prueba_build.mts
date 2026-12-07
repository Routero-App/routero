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

const RAIZ = path.resolve(import.meta.dirname, "..");
const DIST = path.join(RAIZ, "dist", "index.html");
const SITIO = path.join(RAIZ, "dist", "sitio");
const CAPTURAS = path.join(RAIZ, "pruebas", "capturas");
fs.mkdirSync(CAPTURAS, { recursive: true });

let bien = 0;
let mal = 0;

function chequeo(nombre: string, condicion: unknown, detalle: unknown = ""): void {
  if (condicion) {
    bien++;
    console.log("✓ " + nombre);
  } else {
    mal++;
    console.log(
      "✗ " + nombre + (detalle ? "\n    → " + (typeof detalle === "string" ? detalle : JSON.stringify(detalle)) : "")
    );
  }
}

/** src/href of tags that load resources, looking only at the markup (the content of <script> and <style> is removed). */
function atributosDeRecursos(html: string): [string[], string] {
  let marcado = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, "$1</script>");
  marcado = marcado.replace(/(<style\b[^>]*>)[\s\S]*?<\/style>/gi, "$1</style>");
  const salida: string[] = [];
  for (const etq of marcado.match(/<(?:script|link|img|iframe|source|audio|video|embed|object)\b[^>]*>/gi) ?? []) {
    for (const m of etq.matchAll(/\s(src|href|data)\s*=\s*["']([^"']*)["']/gi)) {
      if (!m[2].startsWith("data:")) salida.push(etq.slice(0, 120));
    }
  }
  return [salida, marcado];
}

/** Serves dist/sitio over http://localhost (like a hosting) and checks that the app starts, that the service worker installs (it stores
    all its FILES) and that, without network, the app opens again from the stored copy. */
async function probarSitioHttp(): Promise<void> {
  const { url: base, cerrar } = await servidorEstatico(SITIO);
  const url = base + "index.html";
  const errores: string[] = [];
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
        if (m.type() === "error") errores.push(`consola: ${m.text()}`);
      });
      pg.on("pageerror", (e) => errores.push(`error de página: ${e.message}`));
      await pg.goto(url);
      await pg.waitForSelector("body.listo", { timeout: 15000 });
      chequeo("dist/sitio servido por http arranca", true);
      const activo = await pg.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active));
      chequeo("dist/sitio: service worker instalado y activo", activo);
      await ctx.setOffline(true);
      await pg.reload();
      let sinRed: boolean;
      try {
        await pg.waitForSelector("body.listo", { timeout: 15000 });
        sinRed = true;
      } catch {
        sinRed = false;
      }
      chequeo("dist/sitio: sin internet la app vuelve a abrir (copia del service worker)", sinRed);
      chequeo("dist/sitio: 0 errores de consola", !errores.length, errores.slice(0, 10).join("\n    "));
    } finally {
      await nav.close();
    }
  } finally {
    await cerrar();
  }
}

/** Every file under `carpeta`, as [directory, name] pairs (os.walk). */
function archivos(carpeta: string): [string, string][] {
  return fs
    .readdirSync(carpeta, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => [e.parentPath, e.name]);
}

async function main(): Promise<void> {
  // 1. build
  const r = spawnSync("node", ["build.js"], { cwd: RAIZ, encoding: "utf8" });
  console.log(r.stdout.trim());
  if (r.stderr.trim()) console.log(r.stderr.trim());
  chequeo("node build.js termina sin error", r.status === 0, r.stderr);
  if (!fs.existsSync(DIST)) {
    console.log("No se generó dist/index.html");
    process.exit(1);
  }

  // 2. static review
  const html = fs.readFileSync(DIST, "utf8");
  const tam = fs.statSync(DIST).size;
  chequeo(`dist/index.html pesa ${(tam / 1024).toFixed(0)} KB (< 2 MB)`, tam < 2 * 1024 * 1024);
  chequeo(
    "empieza con <!DOCTYPE html> y trae cabecera con versión y fecha de build",
    html.startsWith("<!DOCTYPE html>") && /<!-- La Popular · Ventas — versión [^ ]+ — build \d{4}-\d\d-\d\d/.test(html)
  );
  const [restos, marcado] = atributosDeRecursos(html);
  chequeo("ninguna referencia a archivos locales o de internet en src/href", !restos.length, restos.slice(0, 5));
  chequeo('sin <link rel="manifest">', !/<link[^>]+rel=["']?manifest/i.test(marcado));
  chequeo(
    "service worker desactivado (window.LP_SIN_SW = true antes de los scripts)",
    marcado.indexOf("<script>") >= 0 && html.indexOf("window.LP_SIN_SW = true") < html.indexOf("/* js/")
  );
  const cssRemoto = [...html.matchAll(/url\(\s*["']?(?!data:|#)([^"')]+)/g)].map((m) => m[1]);
  chequeo("CSS sin url() a archivos", !cssRemoto.length, cssRemoto.slice(0, 5));
  const index = fs.readFileSync(rutaIndex(), "utf8");
  const nScripts = (index.match(/<script\b[^>]*\bsrc=/gi) ?? []).length;
  const nInline = (html.match(/<script>\/\* [^*]+ \*\//g) ?? []).length;
  chequeo(
    `los ${nScripts} <script src> de index.html están en línea y en el mismo orden`,
    nScripts === nInline &&
      JSON.stringify([...index.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)/gi)].map((m) => m[1])) ===
        JSON.stringify([...html.matchAll(/<script>\/\* ([^*]+?) \*\//g)].map((m) => m[1])),
    [nScripts, nInline]
  );

  // 3. open in Chrome
  const errores: string[] = [];
  const pedidos: string[] = [];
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
        if (m.type() === "error") errores.push(`consola ${m.type()}: ${m.text()}`);
      });
      pg.on("pageerror", (e) => errores.push(`error de página: ${e.message}`));
      pg.on("request", (rq) => pedidos.push(rq.url()));
      const url = "file://" + DIST;
      await pg.goto(url);
      let arranco: boolean;
      try {
        await pg.waitForSelector("body.listo", { timeout: 15000 });
        arranco = true;
      } catch (e) {
        arranco = false;
        errores.push(`no arrancó: ${e}`);
      }
      chequeo("la app arranca (body.listo)", arranco);
      chequeo("barra lateral visible", await pg.locator("#barra").isVisible());

      const enlaces = pg.locator("#nav-lateral a, #nav-lateral button");
      const n = await enlaces.count();
      chequeo(`menú lateral con ${n} secciones (SPEC: 9)`, n >= 9);
      for (let i = 0; i < n; i++) {
        const el = enlaces.nth(i);
        if (!(await el.isVisible()) && (await pg.locator("#btn-mostrar-barra").isVisible())) {
          await pg.click("#btn-mostrar-barra");
          await pg.waitForTimeout(300);
        }
        const texto = (await el.innerText()).trim().split("\n")[0];
        await el.click();
        await pg.waitForTimeout(300);
        const titulo = (await pg.locator("#titulo").innerText()).trim();
        const hayContenido = await pg.evaluate(() => document.getElementById("contenido")!.innerText.trim().length > 0);
        const activo = await pg.evaluate((i) => {
          const e = document.querySelectorAll("#nav-lateral a, #nav-lateral button")[i];
          return e.classList.contains("activo") || e.getAttribute("aria-current") === "page";
        }, i);
        await pg.screenshot({
          path: path.join(
            CAPTURAS,
            `build-${String(i + 1).padStart(2, "0")}-${
              texto
                .toLowerCase()
                .replace(/[^\p{L}\p{N}_]+/gu, "-")
                .replace(/^-+|-+$/g, "") || "x"
            }.png`
          ),
        });
        chequeo(
          `sección «${texto}»: título «${titulo}», con contenido${activo ? ", marcada activa" : ""}`,
          !!titulo && hayContenido
        );
      }
      // reload: it still starts from file://
      await pg.reload();
      await pg.waitForSelector("body.listo", { timeout: 15000 });
      chequeo("recarga sin problemas", true);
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
      chequeo("ningún service worker registrado", sw === 0, sw);

      const externos = pedidos.filter(
        (u) =>
          !(
            u.startsWith("data:") ||
            u.startsWith("blob:") ||
            u.startsWith("about:") ||
            u.split("#")[0].split("?")[0] === url
          )
      );
      chequeo(
        `el navegador no pidió ningún otro archivo (${pedidos.length} pedidos en total)`,
        !externos.length,
        externos.slice(0, 5)
      );
      chequeo("0 errores de consola", !errores.length, errores.slice(0, 10).join("\n    "));
    } finally {
      await nav.close();
    }
  }

  // 4. dist/sitio (compiled: the individual sources are bundled into hashed files, so the check runs on the BUILT index.html)
  const faltan = ["index.html", "sw.js", "manifest.webmanifest"].filter((f) => !fs.existsSync(path.join(SITIO, f)));
  const indexSitio = !faltan.length ? fs.readFileSync(path.join(SITIO, "index.html"), "utf8") : "";
  for (const m of indexSitio.matchAll(/\b(?:src|href)=["']([^"'#?]+)/g)) {
    const ref = m[1];
    if (!/^[a-z]+:|^\/\//.test(ref) && !fs.existsSync(path.join(SITIO, ref))) faltan.push(ref);
  }
  chequeo("dist/sitio/ tiene index.html, sw.js, manifest y todo lo que pide su index.html", !faltan.length, faltan);
  const robots = fs.existsSync(path.join(SITIO, "robots.txt"))
    ? fs.readFileSync(path.join(SITIO, "robots.txt"), "utf8")
    : "";
  chequeo(
    "dist/sitio/robots.txt keeps the app out of search engines (only the sales site is indexed)",
    /^User-agent: \*\s+Disallow: \/\s*$/.test(robots),
    robots
  );
  const scripts = [...indexSitio.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)/g)].map((m) => m[1]);
  chequeo(
    `dist/sitio/index.html carga 3 archivos compilados con hash en el mismo orden (cabecera, splash, app) en lugar de los ${nScripts} de index.html`,
    JSON.stringify(scripts.map((x) => x.replace(/\.[0-9a-f]{10}\.js$/, ""))) ===
      JSON.stringify(["js/cabecera", "js/splash", "js/app"]),
    scripts
  );
  const todos = archivos(SITIO);
  const sueltos = todos
    .filter(
      ([d, f]) =>
        ["js", "css"].includes(path.relative(SITIO, d).split(path.sep)[0]) &&
        !/^[a-z0-9-]+\.[0-9a-f]{10}\.(js|css)$/.test(f) &&
        f !== "SUPABASE-LICENSE.txt"
    )
    .map(([d, f]) => path.relative(SITIO, path.join(d, f)));
  chequeo(
    "dist/sitio sin archivos fuente sueltos en js/ ni css/ (ni source maps)",
    !sueltos.length && !todos.some(([, f]) => f.endsWith(".map")),
    sueltos.slice(0, 5)
  );

  await probarSitioHttp();

  console.log(`\n${bien} ✓   ${mal} ✗`);
  process.exit(mal ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
