/*
  pruebas/e2e_csp.mts — the PUBLISHED site (dist/sitio built like Cloudflare Pages) served with the headers of its own
  dist/sitio/_headers (what Pages will really serve; Content-Security-Policy included) and walked through in Chrome: any policy
  violation, error or request to a server that is not the simulated Supabase makes the test fail. Beforehand it checks that _headers
  exists and matches herramientas/cabeceras.js (the single source).

  It builds the site with the same command as Cloudflare Pages (node herramientas/build-pages.js app) if dist/sitio is not the published one.
  Supabase (Auth, RPC and Storage) is ALWAYS the fake server of pruebas/e2e_login.mts: a real one is never touched.

  Walk-through: splash screen (external script) · service worker (precache, control, offline) · create company (sign-up) ·
  product with own photo (Storage) and reference photo · customer (Enter does not submit the form) · point of sale and payment ·
  receipt preview · system printing (window.print) · export · sign out.   Usage: node pruebas/e2e_csp.mts
*/
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { chromium, type Page, type Request, type Route } from "playwright";
import { elegirMetodo } from "./pos_ayuda.mts";
import * as L from "./e2e_login.mts";
import { IDIOMA_ES } from "./idioma_es.mts";
import { servidor, cabecerasPublicadas, cabecerasFuente, RAIZ } from "./servidor_pages.mts";

declare const LP: any; // page global of the app

export const SITIO = path.join(RAIZ, "dist", "sitio");
export const EMPRESA = "e0000000-0000-4000-8000-0000000000c5";
export const CAP = path.join(RAIZ, "pruebas", "capturas");
fs.mkdirSync(CAP, { recursive: true });
export const ESCUCHA = `
window.__csp = [];
document.addEventListener('securitypolicyviolation', function (e) {
  var d = e.violatedDirective + ' ← ' + e.blockedURI + ' (' + (e.sourceFile || '').split('/').pop() + ':' + e.lineNumber + ')';
  window.__csp.push(d); console.error('CSPVIOL ' + d);
});
`;

export function pngBytes(width = 64, height = 64): Buffer {
  const chunk = (t: string, d: Buffer): Buffer => {
    const type = Buffer.from(t, "latin1");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(d.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([type, d])));
    return Buffer.concat([length, type, d, crc]);
  };
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row: number[] = [0];
    for (let x = 0; x < width; x++) row.push((x * 4) % 256, (y * 4) % 256, 150);
    rows.push(Buffer.from(row));
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// The published build needs ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY: the test uses the FAKE project of pruebas/e2e_login.mts, so the
// CSP, the compiled configuration and the fake server agree. (herramientas/cabeceras.js reads the same variables: cabecerasFuente().)
process.env.ROUTERO_SUPABASE_URL = "https://" + L.HOST;
process.env.ROUTERO_SUPABASE_KEY = L.KEY;
const ENTORNO_LOCAL = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !["ROUTERO_SUPABASE_URL", "ROUTERO_SUPABASE_KEY", "ROUTERO_PUBLICO"].includes(k)
  )
);

/** Leaves dist/ as a plain local `node build.js` makes it (no variables: login off) for the other tests. */
export function reconstruirLocal(): void {
  execFileSync("node", ["build.js"], { cwd: RAIZ, stdio: ["inherit", "ignore", "inherit"], env: ENTORNO_LOCAL });
}

/** dist/sitio must be the published one: compiled, without the pilot's key, with the fake Supabase configuration and with _headers. */
export function asegurarSitio(): boolean {
  const published = (): boolean => {
    try {
      const app = fs.readdirSync(path.join(SITIO, "js")).filter((f) => /^app\.[0-9a-f]{10}\.js$/.test(f));
      const js = app.length === 1 ? fs.readFileSync(path.join(SITIO, "js", app[0]), "utf8") : "";
      return (
        !js.includes("LP_SUPABASE") && js.includes("https://" + L.HOST) && fs.existsSync(path.join(SITIO, "_headers"))
      );
    } catch {
      return false;
    }
  };
  if (published() && process.env.ROUTERO_CSP_SIN_BUILD === "1") return false;
  execFileSync("node", ["herramientas/build-pages.js"], { cwd: RAIZ, stdio: ["inherit", "ignore", "inherit"] });
  assert.ok(published(), "no se pudo armar el sitio publicado");
  return true;
}

async function main(): Promise<void> {
  const built = asegurarSitio();
  try {
    await run();
  } finally {
    if (built) {
      // leaves dist/ as node build.js makes it for the other tests
      reconstruirLocal();
    }
  }
}

async function run(): Promise<void> {
  const published = cabecerasPublicadas(SITIO);
  assert.deepEqual(
    published,
    cabecerasFuente(),
    "dist/sitio/_headers no coincide con herramientas/cabeceras.js: " + JSON.stringify(published)
  );
  const header = published["/*"];
  const csp = header["Content-Security-Policy"];
  assert.ok(!csp.includes("'unsafe-eval'") && !/script-src[^;]*'unsafe-inline'/.test(csp), csp);
  // S-18: Supabase pinned to the exact host of the configured project (no *.supabase.co)
  assert.ok(!csp.includes("*.supabase"), csp);
  assert.ok(
    csp.includes(`connect-src 'self' https://${L.HOST} wss://${L.HOST};`) &&
      csp.includes(`img-src 'self' data: blob: https://${L.HOST};`),
    csp
  );
  const { url, cerrar: close } = await servidor(SITIO);
  let n = 0;
  const step = (t: string): void => {
    n++;
    console.log("  " + String(n).padStart(2) + ". " + t);
  };
  const photo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tmp")), "foto.png");
  fs.writeFileSync(photo, pngBytes());
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const fake = new L.Falso({}, {});
      const storage: Record<string, Buffer | null> = {};
      const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
      await ctx.addInitScript(IDIOMA_ES + "window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;" + ESCUCHA); // REAL splash and service worker
      const supabase = async (route: Route, req: Request): Promise<void> => {
        const ruta = req
          .url()
          .replace(/^https:\/\/[^/]+/, "")
          .split("?")[0];
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
        if (ruta.startsWith("/storage/v1/object/")) {
          const key = ruta.split("/routero-fotos/").at(-1) as string;
          if (req.method() === "POST") {
            storage[key] = req.postDataBuffer();
            return route.fulfill({
              status: 200,
              headers: { ...L.CORS, "content-type": "application/json" },
              body: `{"Key":"routero-fotos/${key}"}`,
            });
          }
          if (req.method() === "GET")
            return route.fulfill({
              status: 200,
              headers: { ...L.CORS, "content-type": "image/png" },
              body: pngBytes(),
            });
        }
        if (ruta.endsWith("/rpc/routero_legal_estado") || ruta.endsWith("/rpc/routero_legal_aceptar")) {
          // published legal documents: simulated status and acceptance evidence
          const email = fake.correo_de(req.headers()) as string;
          const body = JSON.parse(req.postData() || "{}");
          const r = ruta.endsWith("estado")
            ? { usuario_id: L.uid(email), habilitado: false, vigente: true }
            : { id: body.p_evento, fecha_servidor: "2026-11-25T20:00:00Z", registrado: true };
          return route.fulfill({
            status: 200,
            headers: { ...L.CORS, "content-type": "application/json" },
            body: JSON.stringify(r),
          });
        }
        if (ruta.endsWith("/rpc/routero_crear_empresa")) {
          // company id shaped like a UUID (the Storage paths require it)
          const email = fake.correo_de(req.headers()) as string;
          const name = JSON.parse(req.postData() as string).p_nombre.trim();
          fake.llamadas.push(["POST", ruta, { p_nombre: name }, req.url()]);
          (fake.membresias[email] ??= []).push({
            empresa_id: EMPRESA,
            empresa: name,
            rol: "dueno",
            marca: { nombre: name },
          });
          return route.fulfill({
            status: 200,
            headers: { ...L.CORS, "content-type": "application/json" },
            body: JSON.stringify({ empresa_id: EMPRESA, rol: "dueno" }),
          });
        }
        return fake.manejar(route, req);
      };
      await ctx.route(new RegExp("^https://" + L.escapar(L.HOST) + "/"), supabase);
      const seenWs: string[] = [];
      await ctx.routeWebSocket(new RegExp("^wss://" + L.escapar(L.HOST) + "/"), (ws) => {
        seenWs.push(ws.url()); // simulated Realtime: never reaches the internet
      });
      const external: string[] = [];
      await ctx.route(new RegExp("^https?://(?!127\\.0\\.0\\.1|" + L.escapar(L.HOST) + ")"), async (route, req) => {
        external.push(req.url());
        await route.abort();
      });
      const pg = await ctx.newPage();
      const consoleLines: string[] = [];
      pg.on("console", (m) => {
        if ((m.type() === "error" || m.type() === "warning") && !m.text().includes("Failed to load resource"))
          consoleLines.push(m.text());
      });
      pg.on("pageerror", (e) => consoleLines.push("pageerror: " + e.message));
      const go = (l: string): Promise<void> =>
        pg.evaluate((h) => {
          location.hash = h;
        }, l);

      // ---- 0) the headers reach the browser ----
      const r = (await pg.goto(url))!;
      const h = r.headers();
      assert.ok(
        h["content-security-policy"] === csp &&
          h["x-content-type-options"] === "nosniff" &&
          h["content-security-policy"].includes("frame-ancestors 'none'"),
        JSON.stringify(h)
      );
      assert.ok(
        h["referrer-policy"] === "strict-origin-when-cross-origin" &&
          h["strict-transport-security"].startsWith("max-age=") &&
          h["permissions-policy"].includes("camera=(self)"),
        JSON.stringify(h)
      );
      assert.ok(
        Object.entries(header).every(([k, v]) => h[k.toLowerCase()] === v),
        JSON.stringify(h)
      );
      step(
        "El sitio llega con las cabeceras de dist/sitio/_headers = herramientas/cabeceras.js (CSP estricta, nosniff, X-Frame-Options, Referrer-Policy, HSTS, Permissions-Policy)"
      );

      // ---- 1) start-up: the splash screen (external script) goes away and the sign-in appears ----
      await pg.waitForSelector("#lg-correo", { timeout: 15000 });
      await pg.waitForFunction(() => !document.getElementById("splash"), undefined, { timeout: 9000 });
      step("Arranque: la pantalla de arranque (js/00-splash.js) corre y se retira; aparece el inicio de sesión");

      // ---- 2) create company (sign-up) ----
      await pg.click("#lg-crear");
      await pg.waitForSelector("#lg-empresa");
      await pg.fill("#lg-empresa", "Panadería CSP");
      await pg.fill("#lg-correo", "csp@x.com");
      await pg.fill("#lg-clave", "clave1234");
      const checkboxes = pg.locator(".legal-casillas input[type=checkbox]"); // with the legal documents published, sign-up asks for both checkboxes
      for (let i = 0; i < (await checkboxes.count()); i++) await checkboxes.nth(i).check();
      await pg.click("#lg-crear-ok");
      await pg.waitForSelector("body.listo");
      await pg.waitForSelector("#nav-lateral .nav-item");
      assert.ok(fake.llamadas.some((c) => c[1].endsWith("routero_crear_empresa")));
      step("Registro: crear empresa y entrar (Auth y RPC hacia Supabase permitidos por connect-src)");

      // ---- 3) service worker (the app registers it when it finishes starting, i.e. already signed in) ----
      await pg.waitForFunction(
        () => navigator.serviceWorker.getRegistration().then((r) => !!(r && r.active)),
        undefined,
        { timeout: 20000 }
      );
      await pg.waitForFunction(() => caches.keys().then((k) => k.some((x) => x.startsWith("routero-"))), undefined, {
        timeout: 20000,
      });
      await pg.reload();
      await pg.waitForSelector("body.listo");
      await pg.waitForTimeout(500);
      const info = await pg.evaluate(async () => {
        const r = await navigator.serviceWorker.getRegistration();
        return [!!navigator.serviceWorker.controller, r && r.active && r.active.state, await caches.keys()];
      });
      assert.ok(info[0], "el service worker no controla la página: " + JSON.stringify(info));
      const before = consoleLines.length;
      await ctx.setOffline(true);
      await pg.reload();
      await pg.waitForSelector("body.listo", { timeout: 15000 });
      await ctx.setOffline(false);
      consoleLines.splice(before); // offline the browser warns about the connections it could not open: not a violation
      step("Service worker: se registra bajo la CSP, precarga, controla la página y la app abre sin internet");

      // ---- 3b) a new service worker version taking control must NOT reload the page: it offers a persistent Reload toast ----
      await pg.evaluate(() => {
        (window as any).__marcaSinRecarga = 1;
        navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));
      });
      await pg.waitForSelector("#toasts .toast-accion", { timeout: 5000 });
      const labels = await pg.evaluate(() => ({
        texto: document.querySelector("#toasts .toast-texto")?.textContent,
        accion: document.querySelector("#toasts .toast-accion")?.textContent,
        esperado: [LP.t("sw.nueva"), LP.t("sw.recargar")],
      }));
      assert.deepEqual([labels.texto, labels.accion], labels.esperado, JSON.stringify(labels));
      await pg.waitForTimeout(8000); // longer than any timed toast lasts: it stays, and the page was not reloaded
      assert.equal(await pg.evaluate(() => (window as any).__marcaSinRecarga), 1, "the page reloaded by itself");
      assert.equal(await pg.locator("#toasts .toast-accion").count(), 1, "the update toast went away by itself");
      await pg.click("#toasts .toast-accion");
      await pg.waitForFunction(() => !(window as any).__marcaSinRecarga, undefined, { timeout: 10000 });
      await pg.waitForSelector("body.listo");
      step("Nueva versión del service worker: no recarga sola; el aviso fijo ofrece Reload y solo al pulsarlo recarga");

      // ---- 4) product with own photo + reference photo ----
      const pid: string = await pg.evaluate(
        () =>
          LP.datos.guardarProducto({
            nombre: "Pan de prueba",
            categoria: "General",
            aplicaSodaTax: false,
            activo: true,
            variantes: [
              {
                tamano: "Unidad",
                sabor: "",
                unidades: 1,
                precio: 1500,
                existencias: 50,
                minimo: 0,
                activo: true,
                sinPrecio: false,
              },
            ],
          }).id
      );
      await go("#/catalogo/" + pid);
      await pg.waitForSelector("#pf-foto-vista");
      const [fc] = await Promise.all([pg.waitForEvent("filechooser"), pg.click("button[data-a=foto-producto]")]);
      await fc.setFiles(photo);
      await pg.waitForSelector("#pf-foto-vista img");
      try {
        await pg.waitForFunction(
          () => (document.querySelector("#pf-foto-vista img") as HTMLImageElement).naturalWidth > 0,
          undefined,
          { timeout: 5000 }
        );
      } catch {
        throw new assert.AssertionError({
          message: "la foto propia no se mostró; consola: " + JSON.stringify(consoleLines.slice(-5)),
        });
      }
      await pg.click("button[data-a=guardar]");
      try {
        await pg.waitForFunction(() => LP.syncEntidad.cuentas().pendientes === 0, undefined, { timeout: 15000 });
      } catch {
        throw new assert.AssertionError({
          message:
            "la cola no se vació. cola=" +
            (await pg.evaluate(() =>
              JSON.stringify(LP.datos.cola().ops.map((o: any) => [o.entidad, o.estado, o.error]))
            )) +
            " storage=" +
            JSON.stringify(Object.keys(storage)) +
            " llamadas=" +
            JSON.stringify(fake.llamadas.map((c) => c[1]).slice(-6)) +
            " consola=" +
            JSON.stringify(consoleLines.slice(-6)),
        });
      }
      assert.equal(
        Object.keys(storage).length,
        1,
        "la foto propia debe subir a Storage (sin fetch de data: bajo la CSP): " + JSON.stringify(Object.keys(storage))
      );
      const ref: string = await pg.evaluate((id) => LP.datos.producto(id).foto, pid);
      assert.ok(ref.startsWith("storage:"), ref.slice(0, 40));
      await go("#/catalogo");
      await pg.waitForSelector("#li-res");
      // S-12: what is published does NOT carry La Popular's reference photos (nor any real company's); a same-origin image does load
      assert.ok(!fs.existsSync(path.join(SITIO, "datos-empresas")), "dist/sitio no debe llevar datos-empresas/");
      const ok = await pg.evaluate(
        (f) =>
          new Promise((res) => {
            const i = new Image();
            i.onload = () => res(i.naturalWidth > 0);
            i.onerror = () => res(false);
            i.src = f;
          }),
        "iconos/icono-192.png"
      );
      const withoutPhoto = await pg.evaluate(
        (f) =>
          new Promise((res) => {
            const i = new Image();
            i.onload = () => res(true);
            i.onerror = () => res(false);
            i.src = "datos-empresas/la-popular/fotos/" + f;
          }),
        "V-agua-deer-park.webp"
      );
      assert.ok(!withoutPhoto, "la foto de La Popular no debe existir en lo publicado");
      assert.ok(ok, "una imagen del mismo origen (img-src 'self') no cargó");
      step(
        "Fotos: la foto propia se reduce, sube a Storage (fetch sin data:) y una imagen del mismo origen carga y las de La Popular no se publican; imágenes data:/blob: permitidas"
      );

      // ---- 5) customer: Enter does not submit the form (it used to be an inline onsubmit) ----
      await go("#/clientes/nuevo");
      await pg.waitForSelector("#cf-nombre");
      await pg.fill("#cf-nombre", "Cliente CSP");
      await pg.press("#cf-nombre", "Enter");
      await pg.waitForTimeout(300);
      assert.ok(
        pg.url().includes("clientes/nuevo") && (await pg.locator("#cf-nombre").inputValue()) === "Cliente CSP",
        "Enter envió el formulario: " + pg.url()
      );
      await pg.fill("#cf-telefono", "2155550111");
      await pg.click("#cf-guardar");
      await pg.waitForFunction(() => LP.datos.clientes().some((c: any) => c.nombre === "Cliente CSP"));
      step("Clientes: Enter en el formulario no lo envía y guardar funciona");

      // ---- 6) point of sale and payment ----
      await go("#/pos");
      await pg.waitForSelector("#pos-q");
      await pg.fill("#pos-q", "pan");
      await pg.waitForSelector(".renglon-var");
      await pg.locator(".renglon-var").first().click();
      await pg.waitForSelector(".modal .teclado");
      await pg.locator(".modal .modal-pie button").last().click();
      await pg.waitForSelector("#pos-lineas .lt-fila:not(.lt-cab)");
      await elegirMetodo(pg, "Efectivo");
      await pg.fill("#pos-recibido", "100.00");
      await pg.click("#pos-cobrar");
      await pg.waitForSelector(".modal #vp-papel");
      assert.equal(await pg.evaluate(() => LP.datos.ventas().filter((v: any) => v.tipo === "venta").length), 1);
      step(
        "Punto de venta: buscar, agregar, cobrar en efectivo y vista previa del recibo (el <style> de la vista previa se aplica)"
      );
      assert.notEqual(
        await pg.evaluate(() => getComputedStyle(document.getElementById("vp-papel")!).fontSize),
        "16px",
        "el <style> de la vista previa no se aplicó"
      );

      // ---- 7) system printer: the receipt is injected into the page with its <style> (no iframe, no script) and window.print() ----
      await pg.evaluate(() => LP.impresionSistema.guardar({ metodo: "sistema", papel: "80" }));
      await pg.evaluate(() => {
        const w = window as any;
        w.__imp = 0;
        w.__rec = null;
        window.print = () => {
          w.__imp++;
          const c = document.getElementById("lp-impresion-sistema"),
            p = c && c.querySelector("[data-cols]");
          w.__rec = c && {
            scripts: c.querySelectorAll("script").length,
            texto: p!.textContent!.length,
            fuente: getComputedStyle(p!).fontSize,
            ancho: getComputedStyle(p!).width,
            estilo: !!document.getElementById("lp-impresion-sistema-estilo"),
          };
        };
      });
      await pg.locator(".modal .modal-pie button", { hasText: "Imprimir" }).click();
      await pg.waitForFunction(() => (window as any).__imp > 0, undefined, { timeout: 8000 });
      const rec = await pg.evaluate(() => (window as any).__rec);
      assert.ok(
        rec && rec.scripts === 0 && rec.texto > 50 && rec.estilo && rec.ancho === "576px" && rec.fuente !== "16px",
        JSON.stringify(rec)
      ); // the injected <style> IS applied
      await pg.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      await pg.locator(".modal .modal-x").last().click();
      step(
        "Imprimir (impresora del sistema): el recibo se inserta sin <script>, su <style> se aplica y se llama a window.print()"
      );

      // ---- 8) export (blob) ----
      await go("#/config/respaldo");
      await pg.waitForSelector("#sec-respaldo button[data-a=exportar]");
      const [d] = await Promise.all([
        pg.waitForEvent("download"),
        pg.locator("#sec-respaldo button[data-a=exportar]").click(),
      ]);
      assert.ok(d.suggestedFilename().endsWith(".json"));
      step("Exportar respaldo (descarga por blob:) funciona");

      // ---- 9) legal pages and delete account (static pages with their own <style>) ----
      const pg2: Page = await ctx.newPage();
      const viol2: string[] = [];
      pg2.on("console", (m) => {
        if ((m.type() === "error" || m.type() === "warning") && !m.text().includes("Failed to load resource"))
          viol2.push(m.text());
      });
      for (const u of ["legal/privacidad.html", "legal/terminos.html", "legal/eliminar-cuenta.html"]) {
        await pg2.goto(url + u);
        await pg2.waitForSelector("main");
      }
      await pg2.close();
      assert.ok(!viol2.length, JSON.stringify(viol2));
      step("Páginas legales y de eliminar cuenta cargan sin violaciones");

      // ---- 10) sign out ----
      await pg.click("#btn-salir");
      await pg.waitForSelector("#lg-correo");

      // ---- 11) what the policy prevents ----
      const clean = [...consoleLines];
      const cspBefore: string[] = await pg.evaluate(() => (window as any).__csp.slice());
      assert.ok(
        !cspBefore.length,
        "violaciones de CSP durante el recorrido normal: " + JSON.stringify(cspBefore.slice(0, 5))
      );
      const block = await pg.evaluate(async () => {
        const r: Record<string, boolean> = {};
        const w = window as any;
        try {
          const s = document.createElement("script");
          s.textContent = "window.__x = 1";
          document.head.appendChild(s);
          r.inline = w.__x === 1;
        } catch (e) {
          r.inline = false;
        }
        try {
          await fetch("https://example.com/");
          r.fetchExterno = true;
        } catch (e) {
          r.fetchExterno = false;
        }
        try {
          await fetch("data:text/plain,hola");
          r.fetchData = true;
        } catch (e) {
          r.fetchData = false;
        }
        const a = document.createElement("div");
        a.innerHTML = '<img src=x onerror="window.__y=1">';
        document.body.appendChild(a);
        await new Promise((ok) => setTimeout(ok, 300));
        r.onerror = w.__y === 1;
        return r;
      });
      assert.deepEqual(block, { inline: false, fetchExterno: false, fetchData: false, onerror: false });
      step("La política bloquea de verdad: script en línea, onerror= inyectado y fetch a otros servidores");
      const expected: number = await pg.evaluate(() => (window as any).__csp.length);
      assert.ok(expected >= 3, "las pruebas negativas deben generar violaciones: " + expected);

      // ---- result: nothing before the negative tests (no violations, no errors, no foreign servers) ----
      assert.ok(
        !clean.length,
        "Errores o avisos de consola durante el recorrido: " + JSON.stringify(clean.slice(0, 5))
      );
      assert.ok(!external.length, "Peticiones a otros servidores: " + JSON.stringify(external.slice(0, 5)));
      step("0 violaciones de CSP no provocadas, 0 errores de consola y 0 peticiones a servidores ajenos");
    } finally {
      await nav.close();
    }
  } finally {
    await close();
  }
  console.log("\nTODO EN VERDE");
}

if (import.meta.main) {
  await main();
}
