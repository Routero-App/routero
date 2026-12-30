/*
  tests/e2e.mts — End-to-end test with Playwright + Google Chrome.

  Usage:
      node tests/e2e.mts            # tests index.html and dist/index.html
      node tests/e2e.mts index      # index.html only
      node tests/e2e.mts dist       # dist/index.html only (run first: node build.js)

  Journey (SPEC §7): new customer with address and phone → new product with 2 sizes × 3 flavors → receive stock → sale of 3 lines
  with a partial cash payment → 3″ and 4″ receipt (+ signature) → balance payment and payment receipt → assign to a truck and mark
  delivered (+ route sheet and load list) → void another sale and check the inventory → export a backup, delete everything, restore →
  reload and check everything persists → return from Star PassPRNT → browser printing → screenshots of every screen at 1194×834,
  834×1194 and 390×844 → 0 console errors.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import { chooseMethod } from "./pos_help.mts";
import { LANGUAGE_ES } from "./language_es.mts";
import { INIT as SEMILLA_REAL, photoPaths } from "./seed_la_popular.mts"; // the invented catalog as fixture (tests/test-data/)

declare const LP: any; // page global of the app

const ROOT = path.resolve(import.meta.dirname, "..");
const SCREENSHOTS = path.join(ROOT, "tests", "screenshots");
fs.mkdirSync(SCREENSHOTS, { recursive: true });
const VIEWS: Record<string, [number, number]> = {
  horizontal: [1194, 834],
  vertical: [834, 1194],
  telefono: [390, 844],
};
const SCREENS = [
  "inicio",
  "pos",
  "ventas",
  "clientes",
  "clientes/nuevo",
  "catalogo",
  "inventario",
  "inventario/movimientos",
  "inventario/faltantes",
  "inventario/recursos",
  "entregas",
  "pagos",
  "config",
];

class Test {
  nombre: string;
  url: string;
  errores: string[] = [];
  pasos = 0;
  ctx!: BrowserContext;
  pg!: Page;
  navegaciones: string[] = [];

  constructor(name: string, url: string) {
    this.nombre = name;
    this.url = url;
  }

  async iniciar(browser: Browser): Promise<void> {
    this.ctx = await browser.newContext({ viewport: { width: 1194, height: 834 }, acceptDownloads: true });
    // Since 1.2 sync requires HTTPS: on file:// we turn it off to test the app alone
    await this.ctx.addInitScript(
      SEMILLA_REAL +
        LANGUAGE_ES +
        "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;"
    );
    await photoPaths(this.ctx);
    this.pg = await this.ctx.newPage();
    this.pg.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") this.errores.push(`consola ${m.type()}: ${m.text()}`);
    });
    this.pg.on("pageerror", (e) => this.errores.push(`error de página: ${e}`));
    // Navigations to starpassprnt:// are not "requests": they are seen through CDP
    const cdp = await this.ctx.newCDPSession(this.pg);
    await cdp.send("Page.enable");
    cdp.on("Page.frameRequestedNavigation", (e) => this.navegaciones.push(e.url));
  }

  // ---------- helpers ----------
  paso(text: string): void {
    this.pasos += 1;
    console.log(`  ${String(this.pasos).padStart(2)}. ${text}`);
  }

  async captura(name: string): Promise<void> {
    await this.pg.waitForTimeout(250);
    await this.pg.screenshot({ path: path.join(SCREENSHOTS, `${this.nombre}-${name}.png`) });
  }

  async ir(route: string): Promise<void> {
    await this.pg.evaluate((r) => {
      location.hash = "#/" + r;
    }, route);
    await this.pg.waitForTimeout(200);
  }

  ev(js: any, arg?: any): Promise<any> {
    return this.pg.evaluate(js, arg);
  }

  modal(): Locator {
    return this.pg.locator(".modal").last();
  }

  async botonModal(text: string): Promise<void> {
    await this.modal().locator(".modal-pie button", { hasText: text }).click();
    await this.pg.waitForSelector(".modal-capa.cerrando", { state: "detached" }); // a dialog that closes finishes its exit transition
  }

  existencias(vid: string): Promise<number> {
    return this.ev((v: string) => LP.datos.variante(v).variante.existencias, vid);
  }

  // ---------- journey ----------
  async correr(): Promise<void> {
    const pg = this.pg;
    await pg.goto(this.url);
    await pg.waitForSelector("body.listo", { timeout: 15000 });
    this.paso("App abierta (modo local: solo memoria)");
    assert.equal(await this.ev(() => LP.datos.ventas().length), 0, "There must be no sales at the start");
    await this.captura("01-inicio-vacio");

    // 1) New customer
    await this.ir("clientes/nuevo");
    await pg.fill("#cf-nombre", "Bodega Prueba E2E");
    await pg.fill("#cf-contacto", "Ramón");
    await pg.fill("#cf-telefono", "(215) 555 0142");
    await pg.fill("#cf-direccion", "100 Market St");
    await pg.fill("#cf-cp", "19106");
    await pg.selectOption("#cf-zona", "Norte");
    await pg.selectOption("#cf-tipo", "Deli / Bodega");
    await pg.fill("#cf-avisoChofer", "Tocar el timbre");
    await pg.locator('input[name="diasFijos"][value="1"]').check();
    await this.captura("02-cliente-form");
    await pg.click("#cf-guardar");
    await pg.waitForFunction(() => location.hash.indexOf("#/clientes/CL-") === 0);
    await expect(pg.locator(".ficha-datos")).toContainText("215-555-0142");
    await expect(pg.locator(".ficha-datos")).toContainText("100 Market St");
    const customerId: string = await pg.evaluate(() => location.hash.split("/")[2]);
    this.paso(`Cliente nuevo ${customerId} con dirección y teléfono 215-555-0142`);
    await this.captura("03-cliente-ficha");

    // 2) New product, 2 sizes × 3 flavors
    await this.ir("catalogo/nuevo");
    await pg.fill("#pf-nombre", "Jugo Prueba E2E");
    await pg.selectOption("#pf-cat", "Jugos y tés");
    await pg.check("#pf-soda");
    for (const t of ["16 oz", "1 L"]) {
      await pg.locator("#pf-tamanos input").fill(t);
      await pg.locator("#pf-tamanos input").press("Enter");
    }
    for (const s of ["Mango", "Piña", "Uva"]) {
      await pg.locator("#pf-sabores input").fill(s);
      await pg.locator("#pf-sabores input").press("Enter");
    }
    await pg.click("button[data-a=combinar]");
    const rows = pg.locator("#pf-var .var-tarjeta"); // each presentation is a card
    await expect(rows).toHaveCount(6);
    for (let i = 0; i < 6; i++) {
      await pg.locator(`#pf-var [data-i="${i}"][data-k="precio"]`).fill(i < 3 ? "12.50" : "18.75");
      await pg.locator(`#pf-var [data-i="${i}"][data-k="unidades"]`).fill("12");
    }
    // cost + suggested price on the first one
    await pg.locator('#pf-var [data-i="0"][data-k="costo"]').fill("10.00");
    await pg.locator('#pf-var button[data-a=sugerido][data-i="0"]').click();
    assert.ok(
      (await pg.locator('#pf-var [data-i="0"][data-k="precio"]').inputValue()) === "11.50",
      "precio sugerido = costo + 1.50"
    );
    await this.captura("04-producto-form");
    await pg.click("button[data-a=guardar]");
    await pg.waitForFunction(
      () => /#\/catalogo\/P/.test(location.hash) || /#\/catalogo\/[a-z0-9-]+$/i.test(location.hash)
    );
    const prod = await this.ev(() => LP.datos.productos().filter((p: any) => p.nombre === "Jugo Prueba E2E")[0]);
    assert.ok(prod && prod["variantes"].length === 6, "producto con 6 variantes");
    this.paso(`Producto nuevo con 2 tamaños × 3 sabores = ${prod["variantes"].length} variantes`);
    const vMango: string = prod["variantes"].filter((v: any) => v["tamano"] === "16 oz" && v["sabor"] === "Mango")[0][
      "id"
    ];
    await this.captura("05-producto-ficha");

    // 3) Receive stock
    await this.ir("inventario");
    await pg.click("#acciones-encabezado button[data-a=recibir]");
    await pg.fill("#rm-nota", "Proveedor Ejemplo, carrito #7");
    for (const [query, boxes] of [
      ["Jugo Prueba E2E 16 oz Mango", "40"],
      ["Coca-Cola Latas 12 oz Original", "100"],
    ]) {
      await pg.click("#rm-agregar");
      await pg.fill("#ev-q", query);
      await pg.waitForTimeout(300);
      await this.modal().locator("[data-v]").first().click();
      await pg.locator('#rm-lineas [data-k="cajas"]').last().fill(boxes);
    }
    await this.captura("06-recibir-mercancia");
    await this.botonModal("Guardar entrada");
    const coca: string = await this.ev(() => {
      const p = LP.datos.productos().filter((p: any) => p.nombre === "Coca-Cola")[0];
      return p.variantes.filter((v: any) => v.tamano.indexOf("Latas 12") === 0 && v.sabor === "Original")[0].id;
    });
    assert.ok(
      (await this.existencias(vMango)) === 40 && (await this.existencias(coca)) === 100,
      "existencias tras la entrada"
    );
    this.paso("Goods received: 40 + 100 boxes");

    // 4) Sale of 3 lines with a partial cash payment
    await this.ir("pos/nueva");
    await pg.click("#pos-btn-cliente");
    await pg.fill("#bc-q", "Bodega Prueba");
    await pg.waitForTimeout(300);
    await this.modal().locator("[data-id]").first().click();
    await expect(pg.locator("#pos-cliente")).toContainText("Bodega Prueba E2E");

    const add = async (
      search: string,
      name: string,
      size?: string,
      flavor?: string,
      keys?: string[],
      price?: string
    ): Promise<void> => {
      // flat list: one row per presentation, searched by name + size + flavor
      await pg.fill("#pos-q", [search, size, flavor].filter((x) => x).join(" "));
      await pg.waitForTimeout(300);
      await pg.locator(".renglon-var", { hasText: name }).first().click();
      const m = this.modal();
      for (const t of keys || []) {
        await m.locator(`.teclado button[data-k="${t}"]`).click();
      }
      if (price) {
        await m.locator("#sv-precio").fill(price);
      }
      await this.botonModal("Agregar al ticket");
      await pg.waitForTimeout(150);
    };

    await add("Jugo Prueba", "Jugo Prueba E2E", "16 oz", "Mango", ["5"]);
    await add("coca cola", "Coca-Cola", "Latas 12 oz", "Original", ["1", "0"]);
    // third line: product without price → it has to be typed
    const unpriced: string | null = await this.ev(() => {
      for (const p of LP.datos.productos()) {
        if (p.activo === false) continue;
        const v = p.variantes.filter((v: any) => v.sinPrecio && v.activo !== false);
        if (v.length === p.variantes.length && p.variantes.length === 1) return p.nombre;
      }
      return null;
    });
    assert.ok(unpriced, "some product in the catalog has no price");
    await pg.fill("#pos-q", unpriced);
    await pg.waitForTimeout(300);
    await pg.locator(".renglon-var", { hasText: unpriced }).first().click();
    await expect(this.modal()).toContainText("no tiene precio");
    await this.captura("07-pos-sin-precio");
    await this.botonModal("Agregar al ticket"); // no price: it must not add
    assert.ok(await this.modal().isVisible(), "it can't be added without a price");
    await this.modal().locator("#sv-precio").fill("9.99");
    await this.botonModal("Agregar al ticket");
    await pg.waitForTimeout(200);
    await expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).toHaveCount(3);
    // remove and undo
    await pg.locator("#pos-lineas [data-a=quitar]").last().click();
    await expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).toHaveCount(2);
    await pg.locator(".toast-deshacer").last().click();
    await expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).toHaveCount(3);
    const total: number = await this.ev(() => LP.datos.calcularVenta(LP.datos.meta("borradorPOS")).total);
    const priceOf = (v: string): Promise<number> => this.ev((v: string) => LP.datos.variante(v).variante.precio, v);
    assert.ok(total === 5 * (await priceOf(vMango)) + 10 * (await priceOf(coca)) + 999, "total en centavos");
    // the draft survives leaving the screen and coming back
    await this.ir("clientes");
    await this.ir("pos");
    await expect(pg.locator("#pos-lineas .lt-fila:not(.lt-cab)")).toHaveCount(3);
    this.paso("Ticket with 3 lines (one without a price forced typing it); the draft survived a reload");
    await chooseMethod(pg, "Efectivo");
    await pg.fill("#pos-recibido", "100.00");
    await expect(pg.locator("#pos-cambio")).toContainText("Pago parcial");
    await expect(pg.locator("#t-total")).toHaveText(/\$[\d,]+\.\d\d/);
    await this.captura("08-pos-ticket");
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal #vp-papel");
    const sale = await this.ev(() => LP.datos.ventas().filter((v: any) => v.tipo === "venta")[0]);
    assert.ok(sale["ticket"] === 25370, `primer ticket 25370 (es ${sale["ticket"]})`);
    assert.ok((await this.ev((id: string) => LP.datos.saldoVenta(LP.datos.venta(id)), sale["id"])) === total - 10000);
    assert.ok((await this.existencias(vMango)) === 35 && (await this.existencias(coca)) === 90);
    this.paso(
      `Venta #25370 guardada: total ${await this.ev((t: number) => LP.util.dinero(t), total)}, pagado $100.00, inventario descontado`
    );
    await expect(pg.locator("#vp-papel")).toContainText("25370");
    for (const t of ["Imprimir", "Firma", "Nueva venta"]) {
      await expect(this.modal().locator(".modal-pie button", { hasText: t })).toHaveCount(1);
    }
    assert.ok((await pg.locator("#vp-papel").getAttribute("data-cols")) === "42");
    await this.captura("09-recibo-3pulgadas");
    await this.modal().locator("[data-papel='4']").click();
    assert.ok((await pg.locator("#vp-papel").getAttribute("data-cols")) === "60");
    await this.captura("10-recibo-4pulgadas");
    this.paso("Receipt preview at 3″ (42 col.) and 4″ (60 col.)");
    // Signature
    await this.botonModal("Firma");
    const cv = pg.locator("#fi-lienzo");
    const box = (await cv.boundingBox())!;
    await pg.mouse.move(box.x + 40, box.y + box.height / 2);
    await pg.mouse.down();
    for (let i = 1; i < 12; i++) {
      await pg.mouse.move(box.x + 40 + i * 30, box.y + box.height / 2 + (i % 2 ? 25 : -25));
    }
    await pg.mouse.up();
    await pg.fill("#fi-nombre", "Ramón");
    await this.botonModal("Confirmar firma");
    await pg.waitForSelector(".modal #vp-papel");
    assert.ok(await this.ev((id: string) => !!LP.datos.venta(id).firma, sale["id"]), "firma guardada");
    await expect(pg.locator("#vp-papel img")).toHaveCount(2); // the signature and the Routero logo that closes the receipt
    await this.captura("11-recibo-con-firma");
    this.paso("Signature captured and visible on the receipt");
    await this.botonModal("Cerrar");

    // 5) Register the balance payment → payment receipt
    await pg.click("button[data-a=pago]");
    await this.modal().locator("[data-monto=saldo]").click();
    await this.captura("12-registrar-pago");
    await this.botonModal("Guardar pago");
    await pg.waitForSelector(".modal #vp-papel");
    await expect(pg.locator("#vp-papel")).toContainText("RECIBO DE PAGO");
    await this.captura("13-recibo-pago");
    assert.ok((await this.ev((id: string) => LP.datos.paymentState(LP.datos.venta(id)), sale["id"])) === "Pagado");
    this.paso(`Pago del saldo ${await this.ev(() => LP.datos.pagos()[1].recibo)} y recibo de pago; venta Pagada`);
    await this.botonModal("Cerrar");

    // 6) Deliveries: assign to a truck and mark delivered
    const date = sale["entrega"]["fecha"];
    await this.ir("entregas?fecha=" + date);
    let stop = pg.locator(`.parada[data-v="${sale["id"]}"]`);
    await stop.locator("select[data-a-cambio=camion]").selectOption("CAM-1");
    await pg.waitForTimeout(200);
    stop = pg.locator(`[data-camion="CAM-1"] .parada[data-v="${sale["id"]}"]`);
    await expect(stop).toHaveCount(1);
    await stop.locator("button[data-a=estado][data-e=en_camino]").click();
    await pg.waitForTimeout(150);
    await pg.locator(`.parada[data-v="${sale["id"]}"] button[data-a=entregado]`).click();
    await pg.fill("#me-quien", "Ramón");
    await this.botonModal("Marcar entregado");
    await expect(pg.locator(`.parada[data-v="${sale["id"]}"]`)).toContainText("Entregado");
    assert.ok((await this.ev((id: string) => LP.datos.venta(id).entrega.estado, sale["id"])) === "entregado");
    await this.captura("14-entregas");
    await pg.locator('[data-camion="CAM-1"] button[data-a=ruta]').click();
    await expect(pg.locator("#vp-papel")).toContainText("HOJA DE RUTA");
    await this.captura("15-hoja-de-ruta");
    await this.botonModal("Cerrar");
    await pg.locator('[data-camion="CAM-1"] button[data-a=carga]').click();
    await expect(pg.locator("#vp-papel")).toContainText("LISTA DE CARGA");
    await this.modal().locator("[data-papel='4']").click();
    await this.captura("16-lista-de-carga-4pulgadas");
    await this.botonModal("Cerrar");
    this.paso("Assigned to Truck 1, On the way → Delivered; route sheet and load list");

    // 7) Another sale and void it → inventory comes back
    const before = await this.existencias(coca);
    await this.ir("pos/nueva");
    await pg.fill("#pos-q", "coca cola latas 12 oz original");
    await pg.waitForTimeout(300);
    await pg.locator(".renglon-var", { hasText: "Coca-Cola" }).first().click();
    await this.modal().locator('.teclado button[data-k="7"]').click();
    await this.botonModal("Agregar al ticket");
    await chooseMethod(pg, "Crédito");
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal #vp-papel");
    await this.botonModal("Cerrar");
    const v2: string = await this.ev(() => LP.datos.ventas().filter((v: any) => v.ticket === 25371)[0].id);
    assert.ok((await this.existencias(coca)) === before - 7);
    await pg.click("button[data-a=anular]");
    await pg.fill("#anular-motivo", "Prueba e2e");
    await this.botonModal("Sí, anular");
    await expect(pg.locator(".aviso-caja.peligro")).toContainText("ANULADA");
    assert.ok((await this.existencias(coca)) === before, "inventario devuelto al anular");
    assert.ok((await this.ev((id: string) => LP.datos.venta(id).estado, v2)) === "anulada");
    await this.captura("17-venta-anulada");
    this.paso(`Venta #25371 anulada: el inventario volvió a ${before} cajas`);

    // Print with Star PassPRNT from the preview, with a real click. It is done in a separate tab: in desktop Chrome the
    // "open starpassprnt?" prompt leaves that tab unresponsive to further taps (on the iPad, Safari goes straight to the PassPRNT app).
    const pg2 = await this.ctx.newPage();
    pg2.on("pageerror", (e) => this.errores.push(`error de página (pestaña 2): ${e}`));
    const navs: string[] = [];
    const cdp2 = await this.ctx.newCDPSession(pg2);
    await cdp2.send("Page.enable");
    cdp2.on("Page.frameRequestedNavigation", (e) => navs.push(e.url));
    // Local mode keeps everything in memory, so the second tab starts empty: it gets a copy of this tab's data through the backup
    // (in Routero mode a second tab reads the company from the server instead).
    const copy = await this.ev(() => JSON.stringify(LP.datos.exportAll()));
    await pg2.goto(pg.url().split("#")[0] + "#/inicio");
    await pg2.waitForSelector("body.listo");
    await pg2.evaluate((j: string) => LP.datos.importarTodo(JSON.parse(j), "reemplazar"), copy);
    await pg2.evaluate((r: string) => LP.ui.ir(r), "ventas/" + sale["id"] + "?recibo=1");
    await pg2.waitForSelector(".modal #vp-papel");
    await pg2.locator(".modal").last().locator(".modal-pie button", { hasText: "Imprimir" }).click();
    for (let _ = 0; _ < 30; _++) {
      if (navs.some((u) => u.startsWith("starpassprnt://"))) break;
      await pg2.waitForTimeout(100);
    }
    const urlsPrnt = navs.filter((u) => u.startsWith("starpassprnt://"));
    assert.ok(urlsPrnt.length, "Print did not navigate to starpassprnt://");
    const u = new URL(urlsPrnt[0]);
    const q = u.searchParams;
    assert.ok(
      u.protocol === "starpassprnt:" && u.host === "v1" && u.pathname === "/print/nopreview",
      urlsPrnt[0].slice(0, 80)
    );
    assert.ok(
      JSON.stringify(q.getAll("size")) === '["576"]' &&
        JSON.stringify(q.getAll("cut")) === '["partial"]' &&
        JSON.stringify(q.getAll("popup")) === '["enable"]',
      JSON.stringify([...q.keys()])
    );
    assert.ok(q.getAll("html")[0].includes("25370") && q.getAll("html")[0].startsWith("<!DOCTYPE html>"));
    assert.ok(q.getAll("back")[0].includes("lp_doc=venta") && q.getAll("back")[0].startsWith("file://"));
    // Without the PassPRNT app installed, after 2.5 s printing through the browser is offered
    await expect(pg2.locator(".modal").last()).toContainText("No se abrió Star PassPRNT", { timeout: 6000 });
    await pg2.screenshot({ path: path.join(SCREENSHOTS, `${this.nombre}-12b-passprnt-no-instalada.png`) });
    await pg2.close();
    this.paso(
      "Print button → starpassprnt://v1/print/nopreview?html=…&size=576&cut=partial&back=… (without the app, it offers the browser)"
    );

    // 8) PassPRNT: well-formed URL and return with error / success
    const urlPrnt: string = await this.ev((id: string) => {
      const x = LP.impresion.preparar({ tipo: "venta", id }, "3");
      return LP.recibo.urlPassPRNT(LP.recibo.html(x.lineas, { puntos: 576, cols: 42 }), {
        puntos: 576,
        back: "file:///x/index.html?lp_doc=a",
        corte: "partial",
      });
    }, sale["id"]);
    assert.ok(
      urlPrnt.startsWith("starpassprnt://v1/print/nopreview?html=") &&
        urlPrnt.includes("&size=576") &&
        urlPrnt.includes("&back=") &&
        urlPrnt.includes("&cut=partial")
    );
    // Coming back from Star PassPRNT is a navigation (a reload of the app). In local mode nothing survives a reload (memory only), so
    // the return is simulated in-page: the URL PassPRNT would open is set and the boot check runs, exactly as 99-arranque does.
    const returnTo = (q: string) =>
      this.ev((q: string) => {
        history.replaceState(null, "", location.href.split("#")[0].split("?")[0] + q);
        LP.impresion.reviewReturn();
      }, q);
    await returnTo(
      `?lp_doc=venta~${sale["id"]}~~&lp_papel=3&lp_volver=${"/ventas/" + sale["id"]}&passprnt_code=5&passprnt_message=PRINTER_OFFLINE`
    );
    await expect(this.modal()).toContainText("fuera de línea");
    await expect(this.modal().locator("button", { hasText: "Reintentar" })).toHaveCount(1);
    assert.ok(
      !pg.url().includes("passprnt_code") && pg.url().endsWith("#/ventas/" + sale["id"]),
      "URL limpia: " + pg.url()
    );
    await this.captura("18-passprnt-error");
    await this.botonModal("Cerrar");
    await returnTo(`?lp_doc=venta~${sale["id"]}~~&lp_volver=/inicio&passprnt_code=0&passprnt_message=SUCCESS`);
    await expect(pg.locator(".toast")).toContainText("Impreso");
    this.paso("Star PassPRNT: correct URL; return with an error (Retry) and with success (Printed ✓)");

    // 9) System printer (test page): the receipt is inserted into the page and window.print() is called
    await this.ev(() => LP.systemPrinting.guardar({ metodo: "sistema", papel: "80" }));
    await this.ir("config/impresora");
    await pg.locator("#sec-impresora button[data-a=prueba]").click();
    await expect(pg.locator("#vp-papel")).toContainText("PAGINA DE PRUEBA");
    await this.captura("19-pagina-de-prueba");
    await this.ev(() => {
      (window as any).__impresiones = 0;
      window.print = () => {
        const c = document.getElementById("lp-impresion-sistema");
        if (c && /PAGINA DE PRUEBA/.test(c.textContent as string)) (window as any).__impresiones++;
      };
    });
    await this.botonModal("Imprimir");
    await pg.waitForFunction(() => (window as any).__impresiones > 0, undefined, { timeout: 5000 });
    await this.ev(() => window.dispatchEvent(new Event("afterprint")));
    await this.ev(() => LP.systemPrinting.guardar({ metodo: "passprnt" }));
    this.paso("System printer: the test page is inserted into the page and window.print() is called");
    await this.botonModal("Cerrar");

    // 10) Backup: export, restore (replace)
    await this.ir("config/respaldo");
    const [d] = await Promise.all([
      pg.waitForEvent("download"),
      pg.locator("#sec-respaldo button[data-a=exportar]").click(),
    ]);
    const route = path.join("/tmp", `respaldo-${this.nombre}.json`);
    await d.saveAs(route);
    const data = JSON.parse(fs.readFileSync(route, "utf8"));
    assert.ok(data["datos"]["ventas"].length === 2 && data["datos"]["pagos"].length === 2);
    const [d2] = await Promise.all([
      pg.waitForEvent("download"),
      pg.locator('#sec-respaldo button[data-csv="clientes"]').click(),
    ]);
    assert.ok(fs.readFileSync((await d2.path()) as string, "utf8").includes("Bodega Prueba E2E"));
    await this.ir("config/respaldo");
    await pg.locator("#cr-archivo").setInputFiles(route);
    await this.modal().locator('input[value="reemplazar"]').check();
    await this.botonModal("Restaurar");
    await this.botonModal("Sí, reemplazar");
    await pg.waitForTimeout(300);
    assert.ok((await this.ev(() => LP.datos.ventas().length)) === 2);
    this.paso("Respaldo .json y CSV descargados; restaurado reemplazando");

    // 11) Everything is consistent in memory (nothing is written to the device: see the last step)
    const c = await this.ev((id: string) => LP.datos.cliente(id), customerId);
    assert.ok(c && c["telefono"] === "215-555-0142" && c["direccion"] === "100 Market St");
    assert.ok(
      (await this.ev(() => LP.datos.productos().filter((p: any) => p.nombre === "Jugo Prueba E2E")[0].variantes))
        .length === 6
    );
    assert.ok(
      (await this.ev(() => LP.datos.ventas().length)) === 2 && (await this.ev(() => LP.datos.pagos().length)) === 2
    );
    assert.ok((await this.existencias(vMango)) === 35 && (await this.existencias(coca)) === 90);
    assert.ok((await this.ev((id: string) => LP.datos.venta(id).entrega.estado, sale["id"])) === "entregado");
    assert.ok((await this.ev(() => LP.datos.config().numeracion.proximoTicket)) === 25372);
    this.paso("At the end: customer, product, sales, payments, stock, delivery and numbering consistent in memory");

    // 12) Demo so the screenshots have data
    await this.ir("config/demo");
    await pg.locator("#sec-demo button[data-a=cargar]").click();
    await pg.waitForTimeout(300);

    // 13) Screenshots of every screen at 3 sizes
    for (const [view, [w, h]] of Object.entries(VIEWS)) {
      await pg.setViewportSize({ width: w, height: h });
      for (const r of [...SCREENS, "ventas/" + sale["id"], "clientes/" + customerId, "catalogo/" + prod["id"]]) {
        await this.ir(r);
        await pg.waitForTimeout(150);
        const screen = r
          .split("?")[0]
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .slice(0, 40);
        await pg.screenshot({ path: path.join(SCREENSHOTS, `${this.nombre}-${view}-${screen}.png`), fullPage: false });
        // nothing overflows horizontally
        const width: number = await this.ev(() => document.documentElement.scrollWidth);
        if (width > w + 1) {
          this.errores.push(`desborde horizontal en ${r} (${view}): ${width}px > ${w}px`);
        }
      }
      // POS modal at each size
      await this.ir("pos");
      await pg.fill("#pos-q", "coca");
      await pg.waitForTimeout(300);
      await pg.locator(".renglon-var", { hasText: "Coca-Cola" }).first().click();
      await this.modal().locator("#sv-cajas").waitFor();
      await pg.screenshot({ path: path.join(SCREENSHOTS, `${this.nombre}-${view}-pos_selector.png`) });
      await this.modal().locator(".modal-x").click();
      await this.ir("ventas/" + sale["id"] + "?recibo=1");
      await pg.waitForSelector(".modal #vp-papel");
      await pg.screenshot({ path: path.join(SCREENSHOTS, `${this.nombre}-${view}-recibo.png`) });
      await this.modal().locator(".modal-x").click();
    }
    this.paso(`Capturas de ${SCREENS.length + 5} pantallas × 3 tamaños`);

    // 14) Console errors
    assert.ok(!this.errores.length, "Errores:\n  " + this.errores.join("\n  "));
    this.paso("0 errores de consola");

    // 15) Nothing on the device: a reload starts from the seed again; no IndexedDB, no localStorage
    const onDisk = await this.ev(async () => ({
      bases: indexedDB.databases ? (await indexedDB.databases()).map((d: any) => d.name) : [],
      local: localStorage.length,
    }));
    assert.deepEqual(onDisk, { bases: [], local: 0 }, JSON.stringify(onDisk));
    await pg.reload();
    await pg.waitForSelector("body.listo");
    assert.equal(await this.ev(() => LP.datos.ventas().length), 0, "after a reload the local mode starts empty again");
    assert.equal(await this.ev((id: string) => LP.datos.cliente(id), customerId), null);
    this.paso("Nothing on the device: no IndexedDB or localStorage; on reload local mode starts over");
    await this.ctx.close();
  }
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  for (const c of which) {
    console.log(`\n== ${routes[c]} ==`);
    const pr = new Test(c, "file://" + routes[c]);
    await pr.iniciar(nav);
    try {
      await pr.correr();
      console.log(`  OK: ${pr.pasos} pasos`);
    } catch (e) {
      failures += 1;
      await pr.captura("FALLA");
      console.log(`  FAIL at step ${pr.pasos + 1}: ${e instanceof Error ? e.message : e}`);
      if (pr.errores.length) {
        console.log("  Console errors:\n   " + pr.errores.join("\n   "));
      }
    }
  }
  await nav.close();
  console.log("\n" + (!failures ? "ALL GREEN" : `${failures} walkthrough(s) with failures`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
