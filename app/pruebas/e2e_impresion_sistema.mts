/*
  pruebas/e2e_impresion_sistema.mts — System printing (js/12-impresion-sistema.js) on the PUBLISHED site (dist/sitio built like
  Cloudflare Pages) served with its own _headers (strict CSP), in Chrome. Supabase is the fake server of pruebas/e2e_login.mts.

    1. Settings → Printer: choose "System printer" and 58 mm paper; saved as the person's preference (server), not in the config.
    2. Sale with the company logo on the receipt; the preview offers 58 mm / 80 mm / Letter.
    3. Print: window.print (stubbed) is called with the receipt injected in the page: content, logo and 32 columns present;
       with print media only the receipt is shown, sized to the paper; afterprint removes it.  Letter: @page size letter.
    4. Native app (fake Capacitor + fake @capgo/capacitor-printer): Printer.printWebView is called instead of window.print.
    5. Star PassPRNT is still the flow when chosen (3″ / 4″ preview, LP.recibo.imprimir with method passprnt).
    0 CSP violations, 0 console errors, 0 requests to other servers. Screenshot: pruebas/capturas/impresion-sistema.png
  Usage: node pruebas/e2e_impresion_sistema.mts
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Page, type Request, type Route } from "playwright";
import { elegirMetodo } from "./pos_ayuda.mts";
import * as L from "./e2e_login.mts";
import { asegurarSitio, reconstruirLocal, pngBytes, ESCUCHA, SITIO, EMPRESA, CAP } from "./e2e_csp.mts";
import { servidor, cabecerasPublicadas, cabecerasFuente } from "./servidor_pages.mts";

declare const LP: any; // page global of the app

const LOGO = "data:image/png;base64," + pngBytes(40, 20).toString("base64");
// The logo lives in private Storage as a reference; the receipt reads the session's in-memory copy (08-fotos-storage.js,
// download covered by e2e_logo.mts). Here the cache is warmed with a stub so the print proves the image reaches the paper.
const LOGO_REF = `storage:${EMPRESA}/logo/c0000000-0000-4000-8000-000000000001.png`;
const CALENTAR_LOGO = ([ref, logo]: [string, string]): void => {
  const c = LP.datos.config();
  c.marca.logo = ref;
  c.marca.logoEnRecibo = true;
  LP.datos.guardarConfig(c);
  LP.fotosStorage.logoEnMemoria = (r: string) => (r === ref ? logo : "");
};

const CAP_FALSO = `
window.__nativo = [];
window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: n => n === 'Printer',
  Plugins: { Printer: {
    printWebView: o => { const c = document.getElementById('lp-impresion-sistema');
      window.__nativo.push({ via: 'printWebView', name: o && o.name, presente: !!c, texto: c ? c.textContent : '',
        cols: c ? c.querySelector('[data-cols]').getAttribute('data-cols') : null });
      return new Promise(ok => setTimeout(ok, 200)); },
    printHtml: o => { window.__nativo.push({ via: 'printHtml' }); return Promise.resolve(); } } } };
window.print = () => { window.__nativo.push({ via: 'window.print' }); };
`;

async function main(): Promise<void> {
  const armado = asegurarSitio();
  try {
    await correr();
  } finally {
    if (armado) {
      reconstruirLocal();
    }
  }
}

async function correr(): Promise<void> {
  assert.deepEqual(
    cabecerasPublicadas(SITIO),
    cabecerasFuente(),
    "dist/sitio/_headers does not match herramientas/cabeceras.js"
  );
  const { url, cerrar } = await servidor(SITIO);
  let n = 0;
  const paso = (t: string): void => {
    n++;
    console.log("  " + String(n).padStart(2) + ". " + t);
  };
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const falso = new L.Falso({}, {});
      const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
      await ctx.addInitScript("window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;" + ESCUCHA);
      const supabase = async (route: Route, req: Request): Promise<void> => {
        const ruta = req
          .url()
          .replace(/^https:\/\/[^/]+/, "")
          .split("?")[0];
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
        if (ruta.endsWith("/rpc/routero_legal_estado") || ruta.endsWith("/rpc/routero_legal_aceptar")) {
          // published legal documents: simulated status and acceptance evidence
          const correo = falso.correo_de(req.headers()) as string;
          const cuerpo = JSON.parse(req.postData() || "{}");
          const r = ruta.endsWith("estado")
            ? { usuario_id: L.uid(correo), habilitado: false, vigente: true }
            : { id: cuerpo.p_evento, fecha_servidor: "2026-11-25T20:00:00Z", registrado: true };
          return route.fulfill({
            status: 200,
            headers: { ...L.CORS, "content-type": "application/json" },
            body: JSON.stringify(r),
          });
        }
        if (ruta.endsWith("/rpc/routero_crear_empresa")) {
          const correo = falso.correo_de(req.headers()) as string;
          const nombre = JSON.parse(req.postData() as string).p_nombre.trim();
          falso.llamadas.push(["POST", ruta, { p_nombre: nombre }, req.url()]);
          (falso.membresias[correo] ??= []).push({
            empresa_id: EMPRESA,
            empresa: nombre,
            rol: "dueno",
            marca: { nombre },
          });
          return route.fulfill({
            status: 200,
            headers: { ...L.CORS, "content-type": "application/json" },
            body: JSON.stringify({ empresa_id: EMPRESA, rol: "dueno" }),
          });
        }
        return falso.manejar(route, req);
      };
      await ctx.route(new RegExp("^https://" + L.escapar(L.HOST) + "/"), supabase);
      await ctx.routeWebSocket(new RegExp("^wss://" + L.escapar(L.HOST) + "/"), () => {});
      const externas: string[] = [];
      await ctx.route(new RegExp("^https?://(?!127\\.0\\.0\\.1|" + L.escapar(L.HOST) + ")"), async (route, req) => {
        externas.push(req.url());
        await route.abort();
      });
      const consola: string[] = [];
      const escuchar = (p: Page): void => {
        p.on("console", (m) => {
          if ((m.type() === "error" || m.type() === "warning") && !m.text().includes("Failed to load resource"))
            consola.push(m.text());
        });
        p.on("pageerror", (e) => consola.push("pageerror: " + e.message));
      };
      let pg = await ctx.newPage();
      escuchar(pg);
      const ir = (p: Page, l: string): Promise<void> =>
        p.evaluate((h) => {
          location.hash = h;
        }, l);

      await pg.goto(url);
      await pg.waitForSelector("#lg-correo", { timeout: 15000 });
      await pg.click("#lg-crear");
      await pg.waitForSelector("#lg-empresa");
      await pg.fill("#lg-empresa", "Print Test Bakery");
      await pg.fill("#lg-correo", "print@x.com");
      await pg.fill("#lg-clave", "clave1234");
      const casillas = pg.locator(".legal-casillas input[type=checkbox]"); // the sign-up now asks for both legal checkboxes (Terms, Privacy)
      for (let i = 0; i < (await casillas.count()); i++) await casillas.nth(i).check();
      await pg.click("#lg-crear-ok");
      await pg.waitForSelector("body.listo");
      await pg.waitForSelector("#nav-lateral .nav-item");
      paso("Published site with strict CSP: company created (fake Supabase)");

      // ---- 1) settings: per-device method + paper ----
      const antes: string = await pg.evaluate(() => JSON.stringify(LP.datos.config().impresion));
      assert.equal(
        await pg.evaluate(() => LP.impresionSistema.metodo(LP.datos.config())),
        "passprnt",
        "default must stay Star PassPRNT"
      );
      await ir(pg, "#/config/impresora");
      await pg.waitForSelector("#sec-impresora input[name=ci-metodo][value=sistema]");
      assert.ok(await pg.locator("#sec-impresora input[name=ci-metodo][value=passprnt]").isChecked());
      await pg.locator("#sec-impresora input[name=ci-metodo][value=sistema]").check();
      await pg.locator("#ci-papel-sis [data-ps='58']").click();
      await pg.locator("#sec-impresora button[data-a=guardar]").click();
      await pg.waitForTimeout(300);
      const pref = await pg.evaluate(() => LP.prefs.leer("impresion"));
      assert.deepEqual(pref, { metodo: "sistema", papel: "58" });
      const guardada = falso.llamadas.filter((c) => c[1].endsWith("routero_guardar_preferencia")).at(-1)![2];
      assert.deepEqual(
        guardada,
        { p_clave: "impresion", p_valor: { metodo: "sistema", papel: "58" } },
        "sent to the server"
      );
      assert.equal(await pg.evaluate(() => localStorage.length), 0, "nothing in localStorage");
      assert.equal(
        JSON.parse(await pg.evaluate(() => JSON.stringify(LP.datos.config().impresion))).metodo,
        JSON.parse(antes).metodo,
        "the method must not be written into the company config"
      );
      await pg.reload();
      await pg.waitForSelector("body.listo");
      await ir(pg, "#/config/impresora");
      await pg.waitForSelector("#sec-impresora input[name=ci-metodo][value=sistema]");
      assert.ok(
        (await pg.locator("#sec-impresora input[name=ci-metodo][value=sistema]").isChecked()) &&
          (await pg.locator("#ci-papel-sis [data-ps='58']").getAttribute("class"))!.includes("activo")
      );
      paso(
        "Settings → Printer: 'System printer' + 58 mm saved as the person's preference (server), company config untouched, kept after reload"
      );

      // ---- 2) sale with the company logo ----
      await pg.evaluate(CALENTAR_LOGO, [LOGO_REF, LOGO] as [string, string]);
      await pg.evaluate(() =>
        LP.datos.guardarProducto({
          nombre: "Sourdough loaf",
          categoria: "General",
          aplicaSodaTax: false,
          activo: true,
          variantes: [
            {
              tamano: "Unit",
              sabor: "",
              unidades: 1,
              precio: 650,
              existencias: 50,
              minimo: 0,
              activo: true,
              sinPrecio: false,
            },
          ],
        })
      );
      await ir(pg, "#/pos");
      await pg.waitForSelector("#pos-q");
      await pg.fill("#pos-q", "sourdough");
      await pg.waitForSelector(".renglon-var");
      await pg.locator(".renglon-var").first().click();
      await pg.waitForSelector(".modal .teclado");
      await pg.locator(".modal .modal-pie button").last().click();
      await pg.waitForSelector("#pos-lineas .lt-fila:not(.lt-cab)");
      await elegirMetodo(pg, "Efectivo");
      await pg.fill("#pos-recibido", "20.00");
      await pg.click("#pos-cobrar");
      await pg.waitForSelector(".modal #vp-papel");
      let botones: unknown = await pg
        .locator(".modal [data-papel]")
        .evaluateAll((bs) =>
          bs.map((b) => [b.getAttribute("data-papel"), b.textContent, b.classList.contains("activo")])
        );
      assert.deepEqual(botones, [
        ["58", "58 mm", true],
        ["80", "80 mm", false],
        ["carta", "Letter", false],
      ]);
      assert.ok(
        (await pg.locator("#vp-info").innerText()).includes("System printer") &&
          (await pg.locator("#vp-papel").getAttribute("data-cols")) === "32"
      );
      await pg.waitForFunction(() => {
        const i = document.querySelector("#vp-papel img") as HTMLImageElement | null;
        return i && i.naturalWidth > 0;
      });
      await pg.waitForFunction(() => !document.getElementById("splash"), undefined, { timeout: 9000 });
      await pg.screenshot({ path: path.join(CAP, "impresion-sistema.png") });
      paso(
        "Receipt preview for the system printer: 58 mm / 80 mm / Letter, 32 columns, company logo shown (screenshot impresion-sistema.png)"
      );

      // ---- 3) print: window.print stubbed ----
      await pg.evaluate(() => {
        const w = window as any;
        w.__prints = [];
        window.print = () => {
          const c = document.getElementById("lp-impresion-sistema"),
            r = c && c.querySelector("[data-cols]"),
            img = c && c.querySelector("img");
          const est = document.getElementById("lp-impresion-sistema-estilo");
          w.__prints.push({
            presente: !!c,
            texto: c ? c.textContent : "",
            cols: r && r.getAttribute("data-cols"),
            papel: r && r.getAttribute("data-papel"),
            logo: !!(img && img.src.startsWith("data:image/png") && img.complete && img.naturalWidth > 0),
            scripts: c ? c.querySelectorAll("script").length : -1,
            estilo: est ? est.textContent : "",
          });
        };
      });
      await pg.locator("#vp-imprimir").click();
      await pg.waitForFunction(() => (window as any).__prints.length === 1, undefined, { timeout: 8000 });
      const r = await pg.evaluate(() => (window as any).__prints[0]);
      assert.ok(r.presente && r.cols === "32" && r.papel === "58" && r.scripts === 0, JSON.stringify(r));
      assert.ok(
        r.texto.includes("Bakery") && r.texto.includes("Sourdough loaf") && r.texto.includes("$6.50"),
        r.texto.slice(0, 300)
      );
      assert.ok(r.logo, "company logo missing from the printed receipt");
      assert.ok(r.estilo.includes("@page{size:58mm auto;margin:0}"), r.estilo.slice(0, 200));
      await pg.emulateMedia({ media: "print" });
      const vista = await pg.evaluate(() => {
        const c = document.getElementById("lp-impresion-sistema")!,
          r = c.querySelector("[data-cols]")!;
        const app = [...document.body.children].filter(
          (e) => e !== c && getComputedStyle(e).display !== "none" && e.tagName !== "SCRIPT" && e.tagName !== "STYLE"
        );
        return {
          visible: getComputedStyle(c).visibility,
          display: getComputedStyle(c).display,
          zoom: getComputedStyle(r).zoom,
          otros: app.map((e) => e.id || e.className),
        };
      });
      await pg.emulateMedia({ media: "screen" });
      assert.ok(vista.visible === "visible" && vista.display === "block" && !vista.otros.length, JSON.stringify(vista));
      assert.ok(Math.abs(parseFloat(vista.zoom) - (58 * 96) / 25.4 / 384) < 0.01, JSON.stringify(vista));
      assert.equal(
        await pg.evaluate(() => getComputedStyle(document.getElementById("lp-impresion-sistema")!).visibility),
        "hidden",
        "must be invisible on screen"
      );
      await pg.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      assert.ok(
        await pg.evaluate(
          () =>
            !document.getElementById("lp-impresion-sistema") && !document.getElementById("lp-impresion-sistema-estilo")
        ),
        "afterprint must remove the receipt"
      );
      paso(
        "Print (58 mm): window.print() with the receipt in the page (content, logo, 32 columns, no script); print media shows only the receipt at 58 mm; afterprint cleans up"
      );

      await pg.locator(".modal [data-papel=carta]").click();
      assert.equal(await pg.locator("#vp-papel").getAttribute("data-cols"), "60");
      await pg.locator("#vp-imprimir").click();
      await pg.waitForFunction(() => (window as any).__prints.length === 2, undefined, { timeout: 8000 });
      const r2 = await pg.evaluate(() => (window as any).__prints[1]);
      assert.ok(
        r2.papel === "carta" && r2.cols === "60" && r2.estilo.includes("@page{size:letter;margin:12.7mm}") && r2.logo,
        r2.estilo.slice(0, 200)
      );
      await pg.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      await pg.locator(".modal .modal-x").last().click();
      paso("Print (Letter): US Letter page, 60 columns, logo included");

      let viol: string[] = await pg.evaluate(() => (window as any).__csp.slice());
      await pg.close();

      // A new tab starts from nothing (session in sessionStorage, data read from the server; this fake server does not store sales):
      // it signs in again and makes the same sale in its own memory.
      const abrirYVender = async (p: Page): Promise<string> => {
        await p.goto(url);
        await p.waitForSelector("#lg-correo", { timeout: 15000 });
        await p.fill("#lg-correo", "print@x.com");
        await p.fill("#lg-clave", "clave1234");
        await p.click("#lg-entrar");
        await p.waitForSelector("body.listo", { timeout: 15000 });
        await p.waitForSelector("#nav-lateral .nav-item");
        return p.evaluate(
          ([ref, logo]: [string, string]) => {
            const c = LP.datos.config();
            c.marca.logo = ref;
            c.marca.logoEnRecibo = true;
            LP.datos.guardarConfig(c);
            LP.fotosStorage.logoEnMemoria = (r: string) => (r === ref ? logo : "");
            const pr = LP.datos.guardarProducto({
              nombre: "Sourdough loaf",
              categoria: "General",
              aplicaSodaTax: false,
              activo: true,
              variantes: [
                {
                  tamano: "Unit",
                  sabor: "",
                  unidades: 1,
                  precio: 650,
                  existencias: 50,
                  minimo: 0,
                  activo: true,
                  sinPrecio: false,
                },
              ],
            });
            const v = pr.variantes[0];
            const b = {
              clienteId: "CL-0000",
              lineas: [
                { productoId: pr.id, varianteId: v.id, descripcion: "Sourdough loaf Unit", cajas: 1, precio: 650 },
              ],
              entrega: { fecha: LP.util.hoy(), camionId: "" },
            };
            return LP.datos.registrarVenta(b, { metodo: "Efectivo", recibido: 2000 }).venta.id;
          },
          [LOGO_REF, LOGO] as [string, string]
        );
      };

      // ---- 4) native app: fake Capacitor + printer plugin ----
      const pn = await ctx.newPage();
      escuchar(pn);
      await pn.addInitScript(CAP_FALSO);
      let venta: string;
      try {
        venta = await abrirYVender(pn);
      } catch {
        throw new assert.AssertionError({
          message:
            "native page did not start: " +
            JSON.stringify(consola.slice(-5)) +
            " | " +
            JSON.stringify(
              await pn.evaluate(() => [document.body.className, location.href, document.body.innerText.slice(0, 300)])
            ),
        });
      }
      assert.ok(await pn.evaluate(() => LP.nativo.activo && !!LP.impresionSistema.pluginNativo()));
      await pn.evaluate((id) => LP.impresion.vistaPrevia({ tipo: "venta", id }), venta);
      await pn.waitForSelector(".modal #vp-papel");
      await pn.locator("#vp-imprimir").click();
      await pn.waitForFunction(
        () => (window as any).__nativo.length > 0 && !document.getElementById("lp-impresion-sistema"),
        undefined,
        { timeout: 8000 }
      );
      const nat = await pn.evaluate(() => (window as any).__nativo);
      assert.ok(
        nat.length === 1 &&
          nat[0].via === "printWebView" &&
          nat[0].presente &&
          nat[0].cols === "32" &&
          nat[0].texto.includes("Sourdough loaf"),
        JSON.stringify(nat)
      );
      viol = viol.concat(await pn.evaluate(() => (window as any).__csp.slice()));
      await pn.close();
      paso(
        "Native app: Printer.printWebView (AirPrint / Android print) prints the injected receipt; no window.print; removed afterwards"
      );

      // ---- 5) Star PassPRNT unchanged ----
      pg = await ctx.newPage();
      escuchar(pg);
      venta = await abrirYVender(pg);
      await pg.evaluate(() => LP.impresionSistema.guardar({ metodo: "passprnt" }));
      await pg.evaluate(() => {
        const w = window as any;
        w.__pass = [];
        LP.recibo.imprimir = (_l: unknown, c: any, op: any) => {
          w.__pass.push({ metodo: c.impresion.metodo, papel: c.impresion.papel, back: op && op.back });
          return { ok: true, metodo: "passprnt", copias: 1 };
        };
      });
      await pg.evaluate((id) => LP.impresion.vistaPrevia({ tipo: "venta", id }), venta);
      await pg.waitForSelector(".modal #vp-papel");
      botones = await pg
        .locator(".modal [data-papel]")
        .evaluateAll((bs) => bs.map((b) => b.getAttribute("data-papel")));
      assert.ok(
        JSON.stringify(botones) === JSON.stringify(["3", "4"]) &&
          (await pg.locator("#vp-info").innerText()).includes("Star PassPRNT"),
        JSON.stringify(botones)
      );
      await pg.locator("#vp-imprimir").click();
      await pg.waitForTimeout(300);
      const ps = await pg.evaluate(() => (window as any).__pass);
      assert.ok(
        ps.length === 1 && ps[0].metodo === "passprnt" && ps[0].papel === "3" && ps[0].back.includes("lp_doc=venta"),
        JSON.stringify(ps)
      );
      assert.ok(!(await pg.evaluate(() => !!document.getElementById("lp-impresion-sistema"))));
      await pg.locator(".modal .modal-x").last().click();
      paso("Star PassPRNT chosen again: 3″ / 4″ preview and the PassPRNT print path (no system print)");

      viol = viol.concat(await pg.evaluate(() => (window as any).__csp.slice()));
      assert.ok(!viol.length, "CSP violations: " + JSON.stringify(viol.slice(0, 5)));
      assert.ok(!consola.length, "console errors: " + JSON.stringify(consola.slice(0, 5)));
      assert.ok(!externas.length, "requests to other servers: " + JSON.stringify(externas.slice(0, 5)));
      paso("0 CSP violations, 0 console errors, 0 requests to other servers");
    } finally {
      await nav.close();
    }
  } finally {
    await cerrar();
  }
  console.log("\nTODO EN VERDE");
}

if (import.meta.main) {
  await main();
}
