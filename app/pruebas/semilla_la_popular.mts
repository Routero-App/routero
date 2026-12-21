/*
  pruebas/semilla_la_popular.mts — a full catalog (282 products, prices, customers) as a browser-test fixture.

  The app source only carries the NEUTRAL seed (app/public/js/00-datos-semilla.js). The fixture is pruebas/datos-prueba/: an INVENTED
  company with the shape of a real distributor's seed (00-datos-semilla.js) and its reference photos (datos-empresas/). No real company's
  customers or prices are in this repository. Builds never read the fixture. Tests that exercise the catalog inject it before the app's
  scripts run:

    INIT                  JavaScript for addInitScript: evaluates pruebas/datos-prueba/00-datos-semilla.js and pins window.LP.semilla to it,
                          so the neutral seed inside the app (a separate file in index.html, or inside the compiled js/app.<hash>.js of
                          dist/sitio) cannot replace it. Works the same for index.html, dist/index.html and dist/sitio.
    fotoPrivada(ruta)     local file for an app photo path ".../datos-empresas/la-popular/fotos/<file>" (null for anything else), for test
                          HTTP servers that used to serve the photos copied into dist/sitio by the local build.
    rutasFotos(ctx)       Playwright routing (works for file:// too) that answers those photo requests from pruebas/datos-prueba/, as the
                          old repository layout did for index.html (photos sat next to it) and for the local dist/sitio.
*/
import fs from "node:fs";
import path from "node:path";
import type { BrowserContext } from "playwright";

export const REPO = path.resolve(import.meta.dirname, "..", "..");
export const FIXTURE = path.join(REPO, "app", "pruebas", "datos-prueba");
export const SEMILLA = path.join(FIXTURE, "00-datos-semilla.js");
export const FOTOS = path.join(FIXTURE, "datos-empresas", "fotos");

const texto = fs.readFileSync(SEMILLA, "utf8");

export const INIT =
  "(function () { var w = {}; (function (window) {\n" +
  texto +
  "\n})(w); var S = w.LP.semilla;" +
  " window.LP = window.LP || {};" +
  " Object.defineProperty(window.LP, 'semilla', { configurable: true, enumerable: true, get: function () { return S; }, set: function () {} });" +
  " })();\n";

export function fotoPrivada(route: string): string | null {
  const m = /(?:^|\/)datos-empresas\/la-popular\/fotos\/([A-Za-z0-9._-]+)$/.exec(route.split("?")[0].split("#")[0]);
  if (!m) return null;
  const f = path.join(FOTOS, m[1]);
  return fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
}

export async function rutasFotos(ctx: BrowserContext): Promise<void> {
  await ctx.route(/.*\/datos-empresas\/la-popular\/fotos\/[^/]+$/, async (route) => {
    const f = fotoPrivada(route.request().url());
    if (f) await route.fulfill({ path: f, contentType: f.endsWith(".webp") ? "image/webp" : undefined });
    else await route.continue();
  });
}
