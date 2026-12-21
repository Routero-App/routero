/*
  pruebas/visual/revision_visual.mts — Visual and functional quality review (independent from the app's e2e).
  Informative review: runs in the "visual" group (node pruebas/correr.js --grupo visual), it does not block a pull request.

  Usage:
    node pruebas/visual/revision_visual.mts            # the 4 sizes
    node pruebas/visual/revision_visual.mts 1194       # a single width

  What it does:
    1. Opens index.html over file:// in Chrome, loads the demo data and walks through ALL the screens and modals of SPEC §4 at
       1194×834, 1024×768, 834×1194 and 390×844. Saves pruebas/capturas/rev_<screen>_<width>.png
    2. On every screen it checks through the DOM:
         - no horizontal overflow (scrollWidth <= innerWidth)
         - visible buttons / links / fields at least 44 px high (touch target)
         - no "undefined", "NaN" or "[object Object]" on screen
         - 0 console errors
    3. (only at 1194) the user's requirements end to end: new customer with address and phone, new product with sizes × flavors,
       inventory (receive), sale → sale receipt, payment → payment receipt, deliveries, 3″/4″ preview + Star PassPRNT URL,
       persistence after reload.
  Exits with a code != 0 if anything fails. The detail is left in pruebas/capturas/rev_resultado.json.
*/
import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { rutaIndex } from "../ayuda_pagina.mts";
import { elegirMetodo } from "../pos_ayuda.mts";
import { IDIOMA_ES } from "../idioma_es.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "../semilla_la_popular.mts"; // the invented catalog as fixture (pruebas/datos-prueba/)

declare const LP: any; // page global of the app

const ROOT = path.resolve(import.meta.dirname, "..", ".."); // app/
const CAPTCHA_SCRIPT = path.join(ROOT, "pruebas", "capturas");
fs.mkdirSync(CAPTCHA_SCRIPT, { recursive: true });
const URL = "file://" + rutaIndex();
const VIEWS: [number, number][] = [
  [1194, 834],
  [1024, 768], // 1024×768: small landscape iPad (SPEC §0)
  [834, 1194],
  [390, 844],
];

type Revisado = {
  desborde: unknown;
  chicos: string[];
  textoMalo: string[];
  pantalla: string;
  captura: string;
  ancho: number;
  consola: string[];
};

/** Python-style repr of the values that get printed (strings, lists, dicts). */
function repr(v: unknown): string {
  if (typeof v === "string") return v.includes("'") && !v.includes('"') ? `"${v}"` : `'${v.replaceAll("'", "\\'")}'`;
  if (Array.isArray(v)) return "[" + v.map(repr).join(", ") + "]";
  if (v === null || v === undefined) return "None";
  if (typeof v === "object") {
    return (
      "{" +
      Object.entries(v)
        .map(([k, x]) => `${repr(k)}: ${repr(x)}`)
        .join(", ") +
      "}"
    );
  }
  return String(v);
}

// DOM review that runs inside the page.
const JS_REVIEW = () => {
  const r: any = { desborde: null, chicos: [], textoMalo: [] };
  const vw = window.innerWidth;
  const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
  if (sw > vw + 1) {
    // who sticks out?
    const outside: string[] = [];
    document.querySelectorAll("body *").forEach((e) => {
      const b = e.getBoundingClientRect();
      if (b.width && b.right > vw + 1 && getComputedStyle(e).position !== "fixed" && outside.length < 6) {
        outside.push(
          (e.id
            ? "#" + e.id
            : e.tagName.toLowerCase() +
              (e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).join(".") : "")) +
            " →" +
            Math.round(b.right)
        );
      }
    });
    r.desborde = { scrollWidth: sw, innerWidth: vw, fuera: outside };
  }
  const visible = (e: any) => {
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height) return false;
    const cs = getComputedStyle(e);
    if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") return false;
    // covered by an open modal: only what is inside the top modal is reviewed
    const modals = document.querySelectorAll(".modal");
    if (modals.length && !modals[modals.length - 1].contains(e)) return false;
    return true;
  };
  document
    .querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button]")
    .forEach((e: any) => {
      if (!visible(e)) return;
      if (e.closest("#vp-papel, .papel-termico")) return; // the receipt paper is not interface
      if (e.type === "checkbox" || e.type === "radio") {
        // accepted if its label is at least 44 high
        const lab = e.closest("label") || (e.id && document.querySelector('label[for="' + e.id + '"]'));
        if (lab && lab.getBoundingClientRect().height >= 43.5) return;
        // loose checkbox in a table cell: accepted from 28 px (noted in docs/archivo/2026-11/REVISION.md, labels point)
        if (e.closest("td") && e.getBoundingClientRect().height >= 28) return;
      }
      const b = e.getBoundingClientRect();
      if (b.height < 43.5) {
        const t = (e.innerText || e.value || e.getAttribute("aria-label") || e.placeholder || e.name || e.id || "")
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 40);
        r.chicos.push(
          e.tagName.toLowerCase() +
            (e.id ? "#" + e.id : "") +
            (e.className && typeof e.className === "string"
              ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".")
              : "") +
            ' "' +
            t +
            '" ' +
            Math.round(b.width) +
            "×" +
            Math.round(b.height)
        );
      }
    });
  const txt = document.body.innerText;
  ["undefined", "NaN", "[object Object]", "null"].forEach((p) => {
    const re = new RegExp("(^|[^A-Za-z])" + p.replace(/[\[\]]/g, "\\$&") + "([^A-Za-z]|$)");
    const m = txt.match(re);
    if (m) {
      const i = txt.indexOf(m[0]);
      r.textoMalo.push(p + " … " + txt.slice(Math.max(0, i - 40), i + 40).replace(/\s+/g, " "));
    }
  });
  return r;
};

class Revision {
  ancho: number;
  alto: number;
  ctx!: BrowserContext;
  pg!: Page;
  erroresConsola: string[] = [];
  resultados: Revisado[] = []; // one entry per screen
  fallos: string[] = []; // failure texts

  constructor(width: number, height: number) {
    this.ancho = width;
    this.alto = height;
  }

  /** Async part of the constructor (the Python builds the context in __init__). */
  static async crear(nav: Browser, width: number, height: number): Promise<Revision> {
    const r = new Revision(width, height);
    r.ctx = await nav.newContext({ viewport: { width: width, height: height }, acceptDownloads: true });
    await r.ctx.addInitScript(
      SEMILLA_REAL +
        IDIOMA_ES +
        "window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;"
    );
    await rutasFotos(r.ctx);
    r.pg = await r.ctx.newPage();
    r.pg.on("console", (m) => {
      if (m.type() === "error") r.erroresConsola.push(`${m.type()}: ${m.text()}`);
    });
    r.pg.on("pageerror", (e) => {
      r.erroresConsola.push(`pageerror: ${e}`);
    });
    return r;
  }

  // ---------- helpers ----------
  async ev(fn: (arg: any) => any, arg?: unknown): Promise<any> {
    return this.pg.evaluate(fn, arg);
  }

  async ir(route: string): Promise<void> {
    await this.ev((r) => {
      location.hash = "#/" + r;
    }, route);
    await this.pg.waitForTimeout(350);
  }

  modal() {
    return this.pg.locator(".modal").last();
  }

  async botonModal(text: string): Promise<void> {
    await this.modal().locator(".modal-pie button", { hasText: text }).first().click();
    await this.pg.waitForTimeout(250);
  }

  async revisar(name: string): Promise<void> {
    await this.pg.waitForTimeout(300);
    const r = await this.ev(JS_REVIEW);
    const file = `rev_${name}_${this.ancho}.png`;
    await this.pg.screenshot({ path: path.join(CAPTCHA_SCRIPT, file) });
    r.pantalla = name;
    r.captura = file;
    r.ancho = this.ancho;
    r.consola = this.erroresConsola.slice();
    this.erroresConsola.length = 0;
    this.resultados.push(r);
    const brands: string[] = [];
    if (r.desborde) brands.push(`DESBORDE ${repr(r.desborde)}`);
    if (r.chicos.length) brands.push(`${r.chicos.length} objetivos < 44 px`);
    if (r.textoMalo.length) brands.push(`TEXTO MALO ${repr(r.textoMalo)}`);
    if (r.consola.length) brands.push(`CONSOLA ${repr(r.consola)}`);
    console.log(`   ${name.padEnd(28)} ${!brands.length ? "✓" : "✗ " + brands.join(" | ")}`);
    for (const m of brands) {
      this.fallos.push(`[${this.ancho}] ${name}: ${m}`);
    }
  }

  /** Runs a step; if it blows up it notes it and goes on with the rest. */
  async paso(name: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (e) {
      const msg = String((e as Error).message)
        .split("\n")[0]
        .slice(0, 300);
      console.log(`   ${name.padEnd(28)} ✗ NO SE PUDO: ${msg}`);
      this.fallos.push(`[${this.ancho}] ${name}: no se pudo abrir/hacer → ${msg}`);
      try {
        await this.pg.screenshot({ path: path.join(CAPTCHA_SCRIPT, `rev_${name}_${this.ancho}_FALLO.png`) });
        await this.ev(() => LP.ui.cerrarModales());
      } catch {
        // same as the Python: ignored
      }
    }
  }

  comprobar(cond: unknown, text: string): void {
    console.log(`   ${cond ? "✓" : "✗"} ${text}`);
    if (!cond) {
      this.fallos.push(`[${this.ancho}] REQUISITO: ${text}`);
    }
  }

  // ---------- walk through the screens ----------
  async recorrer(): Promise<void> {
    const pg = this.pg;
    await pg.goto(URL);
    await pg.waitForSelector("body.listo", { timeout: 15000 });
    await this.ev(() => LP.datos.cargarDemo());
    await this.ir("inicio");
    await this.paso("inicio", () => this.revisar("inicio"));

    // --- Point of sale ---
    await this.paso("pos", async () => {
      await this.ir("pos/nueva");
      await this.revisar("pos");
    });

    await this.paso("pos-buscar-cliente", async () => {
      await pg.click("#pos-btn-cliente");
      await pg.fill("#bc-q", "Pizza");
      await pg.waitForTimeout(300);
      await this.revisar("pos-buscar-cliente");
      await this.modal().locator("[data-id]").first().click();
      await pg.waitForTimeout(200);
    });

    await this.paso("pos-ticket", async () => {
      await pg.fill("#pos-q", "coca cola");
      await pg.waitForTimeout(350);
      await pg.locator(".renglon-var", { hasText: "Coca-Cola" }).first().click();
      await this.revisar("pos-tamano");
      await this.revisar("pos-sabor");
      for (const k of "10") {
        await this.modal().locator(`.teclado button[data-k="${k}"]`).click();
      }
      await this.revisar("pos-cantidad");
      await this.botonModal("Agregar al ticket");
      for (const [q, name] of [
        ["takis", "Takis"],
        ["pepsi", "Pepsi"],
      ]) {
        await pg.fill("#pos-q", q);
        await pg.waitForTimeout(300);
        await pg.locator(".renglon-var", { hasText: name }).first().click();
        await pg.waitForTimeout(200);
        const m = this.modal();
        await m.locator('.teclado button[data-k="5"]').click();
        await this.botonModal("Agregar al ticket");
      }
      await pg.fill("#pos-q", "");
      await pg.waitForTimeout(200);
      await this.revisar("pos-ticket");
    });

    await this.paso("recibo-venta", async () => {
      await elegirMetodo(pg, "Crédito");
      await pg.click("#pos-cobrar");
      await pg.waitForSelector(".modal #vp-papel", { timeout: 5000 });
      await this.revisar("recibo-venta-3");
      await this.modal().locator("[data-papel='4']").click();
      await pg.waitForTimeout(200);
      await this.revisar("recibo-venta-4");
      await this.modal().locator("[data-papel='3']").click();
    });

    await this.paso("firma", async () => {
      await this.botonModal("Firma");
      await pg.waitForSelector("#fi-lienzo");
      await this.revisar("firma");
      await this.ev(() => LP.ui.cerrarModales());
    });

    await this.paso("ventas", async () => {
      await this.ir("ventas");
      await this.revisar("ventas");
    });

    await this.paso("venta-detalle", async () => {
      const vid = await this.ev(() => LP.datos.ventas().filter((v: any) => !v.demo && v.tipo === "venta")[0].id);
      await this.ir("ventas/" + vid);
      await this.revisar("venta-detalle");
      await pg.click("button[data-a=pago]");
      await pg.waitForSelector(".modal [data-monto=saldo]");
      await this.revisar("venta-registrar-pago");
      await this.modal().locator("[data-monto=saldo]").click();
      await this.botonModal("Guardar pago");
      await pg.waitForSelector(".modal #vp-papel");
      await this.revisar("recibo-pago");
      await this.ev(() => LP.ui.cerrarModales());
    });

    // --- Customers ---
    await this.paso("clientes", async () => {
      await this.ir("clientes");
      await this.revisar("clientes");
    });
    await this.paso("cliente-nuevo", async () => {
      await this.ir("clientes/nuevo");
      await this.revisar("cliente-nuevo");
    });
    await this.paso("cliente-ficha", async () => {
      await this.ir("clientes/CL-1000");
      await this.revisar("cliente-ficha");
    });

    // --- Catalog ---
    await this.paso("catalogo", async () => {
      await this.ir("catalogo");
      await this.revisar("catalogo");
    });

    await this.paso("producto-nuevo", async () => {
      await this.ir("catalogo/nuevo");
      await pg.fill("#pf-nombre", "Producto Revisión");
      for (const t of ["12 oz", "20 oz"]) {
        await pg.locator("#pf-tamanos input").fill(t);
        await pg.locator("#pf-tamanos input").press("Enter");
      }
      for (const s of ["Mango", "Uva", "Fresa"]) {
        await pg.locator("#pf-sabores input").fill(s);
        await pg.locator("#pf-sabores input").press("Enter");
      }
      await pg.click("button[data-a=combinar]");
      await pg.waitForTimeout(250);
      await this.revisar("producto-nuevo");
    });
    await this.paso("producto-ficha", async () => {
      await this.ir("catalogo/P-soda-coca-cola");
      await this.revisar("producto-ficha");
    });

    // --- Inventory ---
    await this.paso("inventario", async () => {
      await this.ir("inventario");
      await this.revisar("inventario");
    });

    await this.paso("inventario-recibir", async () => {
      await this.ir("inventario");
      await pg.click("#acciones-encabezado button[data-a=recibir]");
      await pg.waitForTimeout(250);
      await pg.click("#rm-agregar");
      await pg.fill("#ev-q", "Coca-Cola Latas");
      await pg.waitForTimeout(300);
      await this.revisar("inventario-elegir-variante");
      await this.modal().locator("[data-v]").first().click();
      await pg.waitForTimeout(200);
      await this.revisar("inventario-recibir");
      await this.ev(() => LP.ui.cerrarModales());
    });
    for (const sub of ["movimientos", "faltantes", "recursos"]) {
      await this.paso("inventario-" + sub, async () => {
        await this.ir("inventario/" + sub);
        await this.revisar("inventario-" + sub);
      });
    }

    // --- Deliveries ---
    await this.paso("entregas", async () => {
      const f = await this.ev(
        () =>
          (
            LP.datos.ventas().find((v: any) => v.demo && v.entrega && v.entrega.estado !== "entregado") || {
              entrega: {},
            }
          ).entrega.fecha
      );
      await this.ir("entregas" + (f ? "?fecha=" + f : ""));
      await this.revisar("entregas");
    });

    await this.paso("hoja-ruta", async () => {
      const b = pg.locator("[data-camion] button[data-a=ruta]").first();
      await b.click();
      await pg.waitForSelector(".modal #vp-papel");
      await this.revisar("hoja-ruta");
      await this.ev(() => LP.ui.cerrarModales());
    });

    // --- Payments ---
    await this.paso("pagos", async () => {
      await this.ir("pagos");
      await this.revisar("pagos");
    });

    await this.paso("pagos-registrar", async () => {
      await this.ir("pagos");
      await pg.locator("button[data-a=registrar]").first().click();
      await pg.waitForTimeout(300);
      await this.revisar("pagos-registrar");
      await this.ev(() => LP.ui.cerrarModales());
    });

    // --- Settings ---
    await this.paso("config", async () => {
      await this.ir("config");
      await this.revisar("config");
    });

    await this.paso("config-impresora", async () => {
      await this.ir("config");
      await this.ev(() => document.getElementById("sec-impresora")!.scrollIntoView());
      await this.revisar("config-impresora");
      const g = pg.locator("#sec-impresora button[data-a=guia]");
      if (await g.count()) {
        await g.first().click();
        await pg.waitForTimeout(300);
        await this.revisar("config-guia-passprnt");
        await this.ev(() => LP.ui.cerrarModales());
      }
    });

    // --- Menu on a phone ---
    if (this.ancho < 700) {
      await this.paso("menu-mas", async () => {
        await this.ir("inicio");
        await pg.click("#btn-mas-menu");
        await pg.waitForTimeout(300);
        await this.revisar("menu-mas");
      });
    }
  }

  // ---------- the user's requirements (end to end) ----------
  async requisitos(): Promise<void> {
    const pg = this.pg;
    console.log("  Requisitos del usuario:");
    // 1) New customer with address and phone (through the interface)
    await this.ir("clientes/nuevo");
    await pg.fill("#cf-nombre", "Revisión Deli QA");
    await pg.fill("#cf-telefono", "2155550199");
    await pg.fill("#cf-direccion", "4400 N 5th St");
    await pg.click("#cf-guardar");
    await pg.waitForTimeout(500);
    const c = await this.ev(() => LP.datos.clientes().find((c: any) => c.nombre === "Revisión Deli QA"));
    this.comprobar(
      !!c && c.telefono === "215-555-0199" && c.direccion === "4400 N 5th St",
      `cliente nuevo guardado con dirección y teléfono formateado (${c ? c.telefono : "None"})`
    );
    // 2) New product with sizes × flavors
    await this.ir("catalogo/nuevo");
    await pg.fill("#pf-nombre", "Refresco QA");
    for (const t of ["12 oz", "2 L"]) {
      await pg.locator("#pf-tamanos input").fill(t);
      await pg.locator("#pf-tamanos input").press("Enter");
    }
    for (const s of ["Limón", "Cola"]) {
      await pg.locator("#pf-sabores input").fill(s);
      await pg.locator("#pf-sabores input").press("Enter");
    }
    await pg.click("button[data-a=combinar]");
    await pg.waitForTimeout(200);
    for (let i = 0; i < 4; i++) {
      await pg.locator(`#pf-var [data-i="${i}"][data-k="precio"]`).fill("15.00");
    }
    await pg.click("button[data-a=guardar]");
    await pg.waitForTimeout(500);
    const p = await this.ev(() => LP.datos.productos().find((p: any) => p.nombre === "Refresco QA"));
    this.comprobar(
      !!p && p.variantes.length === 4 && p.variantes.every((v: any) => v.precio === 1500),
      `producto nuevo con 2 tamaños × 2 sabores = ${p ? p.variantes.length : "None"} variantes a $15.00`
    );
    const vid = p ? p.variantes[0].id : null;
    // 3) Inventory: receive goods through the interface
    let ex: any;
    if (vid) {
      await this.ir("inventario");
      await pg.click("#acciones-encabezado button[data-a=recibir]");
      await pg.waitForTimeout(250);
      await pg.click("#rm-agregar");
      await pg.fill("#ev-q", "Refresco QA");
      await pg.waitForTimeout(300);
      await this.modal().locator("[data-v]").first().click();
      await pg.waitForTimeout(200);
      await pg.locator('#rm-lineas [data-k="cajas"]').last().fill("25");
      await this.botonModal("Guardar");
      await pg.waitForTimeout(300);
      ex = await this.ev((v) => LP.datos.variante(v).variante.existencias, vid);
      this.comprobar(ex === 25, `recibir mercancía: existencias 0 → ${ex}`);
    }
    // 4) Sale → sale receipt (3″ and 4″) → payment → payment receipt
    await this.ir("pos/nueva");
    await pg.click("#pos-btn-cliente");
    await pg.fill("#bc-q", "Revisión Deli");
    await pg.waitForTimeout(300);
    await this.modal().locator("[data-id]").first().click();
    await pg.waitForTimeout(200);
    await pg.fill("#pos-q", "Refresco QA");
    await pg.waitForTimeout(300);
    await pg.locator(".renglon-var", { hasText: "Refresco QA" }).first().click();
    await pg.waitForTimeout(200);
    const m = this.modal();
    await m.locator('.teclado button[data-k="4"]').click();
    await this.botonModal("Agregar al ticket");
    await elegirMetodo(pg, "Efectivo");
    await pg.fill("#pos-recibido", "20.00");
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal #vp-papel", { timeout: 5000 });
    const paper = pg.locator("#vp-papel");
    const txt3 = await paper.innerText();
    const cols3 = await paper.getAttribute("data-cols");
    await this.modal().locator("[data-papel='4']").click();
    await pg.waitForTimeout(200);
    const cols4 = await paper.getAttribute("data-cols");
    const v = await this.ev(
      () =>
        LP.datos
          .ventas()
          .filter((v: any) => !v.demo && v.tipo === "venta")
          .slice(-1)[0]
    );
    this.comprobar(
      v.total === 6000 &&
        txt3.includes(String(v.ticket)) &&
        txt3.includes("$60.00") &&
        cols3 === "42" &&
        cols4 === "60",
      `recibo de venta #${v.ticket}: total $60.00 en el papel, 3″=${cols3} col., 4″=${cols4} col.`
    );
    this.comprobar(
      ex === 25 && (await this.ev((v) => LP.datos.variante(v).variante.existencias, vid)) === 21,
      "la venta descontó 4 cajas del inventario"
    );
    this.comprobar(
      (await this.ev((id) => LP.datos.saldoVenta(LP.datos.venta(id)), v.id)) === 4000,
      "pago parcial $20 → saldo $40.00"
    );
    // PassPRNT URL (without leaving the page)
    const url = await this.ev((id) => {
      const cfg = LP.datos.config(),
        sale = LP.datos.venta(id);
      const payments = LP.datos
        .pagosDeVenta(id)
        .map((p: any) => ({ fecha: p.fecha, metodo: p.metodo, referencia: p.referencia, monto: p.monto }));
      const l = LP.recibo.lineasVenta(sale, {
        config: cfg,
        pagos: payments,
        pagado: LP.datos.pagadoVenta(id),
        saldo: LP.datos.saldoVenta(sale),
      });
      const out: any = {};
      ["3", "4"].forEach((pp) => {
        const points = cfg.impresion.puntos[pp],
          cols = cfg.impresion.columnas[pp];
        const h = LP.recibo.html(l, { puntos: points, cols: cols, paraImprimir: true });
        out[pp] = LP.recibo.urlPassPRNT(h, {
          puntos: points,
          back: location.href.split("#")[0] + "?x=1",
          corte: "partial",
        });
        out["lineas" + pp] = LP.recibo.aTexto(l, cols).filter((t: string) => t.length > cols).length;
      });
      return out;
    }, v.id);
    const okUrl = (
      [
        ["3", 576],
        ["4", 832],
      ] as const
    ).every(
      ([pp, s]) =>
        url[pp].startsWith("starpassprnt://v1/print/nopreview?") &&
        url[pp].includes(`size=${s}`) &&
        url[pp].includes("html=") &&
        url[pp].includes("back=") &&
        url[pp].includes("cut=partial")
    );
    this.comprobar(okUrl, "URL de Star PassPRNT bien formada (3″ size=576, 4″ size=832, html, back, cut)");
    this.comprobar(url.lineas3 === 0 && url.lineas4 === 0, "ningún renglón del recibo pasa de 42/60 columnas");
    await this.ev(() => LP.ui.cerrarModales());
    await this.ir("ventas/" + v.id);
    await pg.click("button[data-a=pago]");
    await pg.waitForTimeout(250);
    await this.modal().locator("[data-monto=saldo]").click();
    await this.botonModal("Guardar pago");
    await pg.waitForSelector(".modal #vp-papel", { timeout: 5000 });
    const tp = await pg.locator("#vp-papel").innerText();
    this.comprobar(
      tp.includes("RECIBO DE PAGO") &&
        tp.includes("40.00") &&
        (await this.ev((id) => LP.datos.estadoPago(LP.datos.venta(id)), v.id)) === "Pagado",
      "recibo de pago por el saldo $40.00 y venta Pagada"
    );
    await this.ev(() => LP.ui.cerrarModales());
    // 5) Deliveries: the sale shows on the delivery day; assign truck and mark delivered
    const f = v.entrega.fecha;
    await this.ir("entregas?fecha=" + f);
    const par = pg.locator(`.parada[data-v="${v.id}"]`);
    this.comprobar((await par.count()) === 1, `la venta aparece en Entregas del ${f}`);
    if (await par.count()) {
      const sel = par.locator("select[data-a-cambio=camion]");
      if (await sel.count()) {
        await sel.selectOption("CAM-2");
        await pg.waitForTimeout(250);
      }
      await pg.locator(`.parada[data-v="${v.id}"] button[data-a=entregado]`).click();
      await pg.waitForTimeout(250);
      if (await pg.locator("#me-quien").count()) {
        await pg.fill("#me-quien", "Juan");
      }
      await this.botonModal("Marcar entregado");
      const e = await this.ev((id) => LP.datos.venta(id).entrega, v.id);
      this.comprobar(e.estado === "entregado" && e.camionId === "CAM-2", "asignada al Camión 2 y marcada Entregado");
    }
    // 6) Persistence after reload
    await pg.waitForFunction(() => LP.datos.estado() === "guardado", undefined, { timeout: 6000 });
    const count = () => [
      LP.datos.clientes().length,
      LP.datos.productos().length,
      LP.datos.ventas().length,
      LP.datos.pagos().length,
      LP.datos.movimientos().length,
      LP.datos.config().numeracion.proximoTicket,
    ];
    const before = await this.ev(count);
    await pg.reload();
    await pg.waitForSelector("body.listo", { timeout: 15000 });
    const after = await this.ev(count);
    const ex2 = vid ? await this.ev((v) => LP.datos.variante(v).variante.existencias, vid) : null;
    this.comprobar(
      JSON.stringify(before) === JSON.stringify(after) && ex2 === 21,
      `después de recargar todo sigue igual ${repr(after)} (motor ${await this.ev(() => LP.datos.motor())})`
    );
    const cons = [...this.erroresConsola];
    this.comprobar(!cons.length, `0 errores de consola en el recorrido funcional ${repr(cons.slice(0, 3))}`);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2).map((a) => parseInt(a, 10));
  const widths = args.length ? args : VIEWS.map(([w]) => w);
  const failures: string[] = [];
  const all: Revisado[] = [];
  const nav = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  for (const [w, h] of VIEWS) {
    if (!widths.includes(w)) {
      continue;
    }
    console.log(`\n== ${w}×${h} ==`);
    const r = await Revision.crear(nav, w, h);
    try {
      await r.recorrer();
      if (w === 1194) {
        const r2 = await Revision.crear(nav, w, h); // clean context for the requirements
        try {
          await r2.pg.goto(URL);
          await r2.pg.waitForSelector("body.listo", { timeout: 15000 });
          await r2.requisitos();
        } catch (e) {
          r2.fallos.push(
            `[1194] REQUISITOS: se cortó → ${String((e as Error).message)
              .split("\n")[0]
              .slice(0, 300)}`
          );
          console.log(`   ✗ requisitos cortados: ${(e as Error).message}`);
        }
        failures.push(...r2.fallos);
        await r2.ctx.close();
      }
    } finally {
      failures.push(...r.fallos);
      all.push(...r.resultados);
      await r.ctx.close();
    }
  }
  await nav.close();
  fs.writeFileSync(
    path.join(CAPTCHA_SCRIPT, "rev_resultado.json"),
    JSON.stringify({ fallos: failures, pantallas: all }, null, 1),
    "utf8"
  );
  console.log(`\nPantallas revisadas: ${all.length} · fallos: ${failures.length}`);
  for (const x of failures) {
    console.log("  ✗ " + x);
  }
  process.exitCode = failures.length ? 1 : 0;
}

if (import.meta.main) {
  await main();
}
