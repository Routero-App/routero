/* Languages (English by default, Spanish, per-device persistence, date/money formats, receipt, sign-in screen).
   Usage: node pruebas/e2e_idioma.mts [index|dist]
   Does NOT use IDIOMA_ES: it tests exactly what happens when no language has been chosen. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import { elegirMetodo } from "./pos_ayuda.mts";
import * as L from "./e2e_login.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the invented catalog as fixture (pruebas/datos-prueba/)

declare const LP: any; // page global of the app

const ROOT = L.RAIZ;
const CAP = path.join(ROOT, "pruebas", "capturas");
fs.mkdirSync(CAP, { recursive: true });

// Python's \b is Unicode-aware, JavaScript's is ASCII-only: these lookarounds are the Python word boundary.
const B_START = "(?<![\\p{L}\\p{N}_])";
const B_END = "(?![\\p{L}\\p{N}_])";

// Words that in an English screen give away untranslated text (user data, such as product names, is not looked at)
const SPANISH = new RegExp(
  B_START +
    "(Cargando|Guardar|Cancelar|Cliente|Clientes|Ventas|Inicio|Configuración|Catálogo|Entregas|Pagos|Existencias|" +
    "Buscar|Agregar|Nuevo|Nueva|Borrar|Imprimir|Vender|Cobrar|Saldo|Fecha|Teléfono|Dirección|Precio|Notas?|" +
    "Pendiente|Pagado|Efectivo|Gracias|compra|hoy|ticket abierto|No hay|Elija|Escriba|Seleccione)" +
    B_END,
  "gu"
);

// ---------------------------------------------------------------------------------------------------------------------------------
// Full tour in English: no screen, window, notice (toast), tooltip or placeholder may carry Spanish words.
// The invented test material is used (cargarDemo with a fixed seed) and the USER's data is IGNORED (product, customer,
// category, zone, truck, customer type names, company name); the generic customer CL-0000 is NOT ignored: it is shown translated.
// ---------------------------------------------------------------------------------------------------------------------------------
const SPANISH_WORDS_ES =
  "de|del|para|ninguna|ninguno|presentaci[oó]n|presentaciones|activos|activas|cotizaci[oó]n|cotizaciones|cobrar|cobro|cobros|" +
  "entregado|entregada|entregados|entregadas|entregas|guardar|guardado|guardada|cliente|clientes|venta|ventas|parada|paradas|" +
  "pago|pagos|hoy|ma[nñ]ana|hace|desde|nuevo|nueva|cancelar|aceptar|borrar|eliminar|editar|buscar|agregar|saldo|precio|precios|" +
  "fecha|d[ií]as?|s[ií]|m[aá]s|est[aá]|hay|por|los|las|con|sin|una|que|pagado|pagada|pendientes?|efectivo|cr[eé]dito|p[uú]blico|" +
  "configuraci[oó]n|cat[aá]logo|existencias|tel[eé]fono|direcci[oó]n|nombre|zona|zonas|ruta|chofer|vendedor|imprimir|recibo|firma|" +
  "pedido|pedidos|art[ií]culos?|cuenta|empresa|inicio|elija|escriba|seleccione|cargando|gracias|compra|usted|copia|filas|pulgadas|" +
  "sabor|sabores|movimientos?|todos|todas|volver|siguiente|anterior|descuento|cantidad|caja|cajas|presentaci[oó]n|gu[ií]a";
const SPANISH_WORDS = new RegExp(B_START + "(?:" + SPANISH_WORDS_ES + ")" + B_END, "giu");
const SPANISH_WORDS_ONE = new RegExp(B_START + "(?:" + SPANISH_WORDS_ES + ")" + B_END, "iu");

const JS_VISIBLE_TEXT = () => {
  const t = document.body.innerText;
  const at = [...document.querySelectorAll("[title],[placeholder],[aria-label],[alt]")].flatMap((e) =>
    ["title", "placeholder", "aria-label", "alt"].map((a) => e.getAttribute(a)).filter(Boolean)
  );
  const op = [...document.querySelectorAll("option")].map((o) => o.textContent);
  return t + "\n" + at.join("\n") + "\n" + op.join("\n");
};
const JS_USER_DATA = () => {
  const D = LP.datos,
    s = new Set();
  D.productos().forEach((p: any) => {
    s.add(p.nombre);
    s.add(p.categoria);
    p.variantes.forEach((v: any) => {
      ["tamano", "sabor"].forEach((k) => v[k] && s.add(v[k]));
    });
  });
  D.clientes()
    .filter((c: any) => c.id !== "CL-0000")
    .forEach((c: any) => {
      ["nombre", "direccion", "zona", "contacto", "tipo", "ciudad"].forEach((k) => c[k] && s.add(c[k]));
    });
  const cfg = D.config();
  (cfg.zonas || []).forEach((z: any) => s.add(z));
  (cfg.camiones || []).forEach((c: any) => s.add(c.nombre));
  (cfg.categorias || []).forEach((c: any) => s.add(c));
  (cfg.vendedores || []).forEach((v: any) => s.add(v.nombre || v));
  (cfg.tiposCliente || []).forEach((z: any) => s.add(z));
  const e = cfg.empresa || {};
  s.add(e.nombre);
  s.add((cfg.marca || {}).eslogan);
  s.add(e.avisoLegal);
  return [...s].filter((x: any) => x && String(x).length > 1).map(String);
};
const CLICK_SELECTOR =
  "#contenido button, #contenido a.btn, #contenido [data-a], #contenido .chip, #contenido tr.clic, #contenido .fila-lista, #contenido [data-id]";
const NO_CLICK =
  "delete|clear|erase|sign out|log out|reset|restore|upload|backup|download|export|import|remove all|wipe|test data|demo";

/** Python's repr of a list of strings (for printed lines). */
function pyList(l: (string | null)[]): string {
  return (
    "[" +
    l
      .map((s) =>
        s === null ? "None" : s.includes("'") && !s.includes('"') ? `"${s}"` : `'${s.replace(/'/g, "\\'")}'`
      )
      .join(", ") +
    "]"
  );
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

type Paso = (t: string) => void;

/** Walks the app in English at the given width (1194 = iPad, 390 = phone). Fails if a Spanish word appears. */
async function englishWalkthrough(nav: Browser, url: string, width: number, step: Paso, clicks = 10): Promise<void> {
  const findings = new Map<string, Set<string>>();
  const errors: string[] = [];
  const find = (k: string, where: string): void => {
    if (!findings.has(k)) findings.set(k, new Set());
    findings.get(k)!.add(where);
  };
  const ctx = await nav.newContext({ viewport: { width: width, height: width > 800 ? 834 : 844 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true; window.LP_SEMILLA_EJEMPLO = 4242;"
  );
  await rutasFotos(ctx);
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errors.push(String(e)));
  pg.on("dialog", (d) => d.accept());
  pg.setDefaultTimeout(5000);
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  assert.equal(await pg.evaluate(() => LP.i18n.idioma()), "en");
  assert.equal(await pg.evaluate(() => LP.datos.cargarDemo()), true);
  await pg.evaluate(() => {
    (window as any).__toasts = [];
    new MutationObserver((ms) =>
      ms.forEach((m) =>
        m.addedNodes.forEach((n) => {
          const e = n as Element;
          if (e.classList && e.classList.contains("toast")) (window as any).__toasts.push(n.textContent);
        })
      )
    ).observe(document.body, { childList: true, subtree: true });
  });
  const ignore = (await pg.evaluate(JS_USER_DATA)).sort((a: string, b: string) => b.length - a.length);
  const withoutData = (t: string): string => {
    for (const name of ignore) t = t.split(name).join(" ");
    return t;
  };

  const ver = async (where: string): Promise<void> => {
    const txt = withoutData(await pg.evaluate(JS_VISIBLE_TEXT));
    for (const line of txt.split("\n")) {
      for (const _m of line.matchAll(SPANISH_WORDS)) {
        find(line.trim().slice(0, 100), where);
      }
    }
  };

  const go = async (r: string): Promise<void> => {
    await pg.evaluate((r) => {
      LP.ui.cerrarModales();
      location.hash = "#/" + r;
    }, r);
    await pg.waitForTimeout(300);
  };

  const modal = () => pg.locator(".modal").last();
  const closeModals = () => pg.evaluate(() => LP.ui.cerrarModales());

  const attempt = async (name: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      find(`(el recorrido no pudo hacer: ${name}: ${msg(e).slice(0, 80).replace(/\n/g, " ")})`, name);
    }
    try {
      await pg.waitForTimeout(120);
      await ver(`${name}@${width}`);
    } catch {
      // same as Python: a failed look is ignored
    }
  };

  // 1) flows that change state: point of sale, payment, receipt, sale, payment, delivery, customer, product, inventory
  await attempt("pos", async () => {
    await go("pos/nueva");
    await pg.click("#pos-btn-cliente");
    await pg.waitForTimeout(150);
    await ver("pos-buscar-cliente");
    await pg.fill("#bc-q", "zzzz");
    await pg.waitForTimeout(200);
    await ver("pos-buscar-cliente-vacio");
    await pg.fill("#bc-q", "Pizza");
    await pg.waitForTimeout(200);
    await modal().locator("[data-id]").first().click();
    for (const q of ["coca", "pepsi"]) {
      await pg.fill("#pos-q", q);
      await pg.waitForTimeout(250);
      await pg.locator(".renglon-var").first().click();
      await pg.waitForTimeout(150);
      await ver("pos-selector");
      await modal().locator('.teclado button[data-k="5"]').click();
      await modal().locator("#sv-agregar").click();
      await pg.waitForTimeout(150);
    }
    await pg.fill("#pos-q", "zzzzqq");
    await pg.waitForTimeout(250);
    await ver("pos-busqueda-vacia");
    await pg.fill("#pos-q", "");
    for (const m of ["Efectivo", "Cheque", "Zelle", "Tarjeta", "Crédito"]) {
      await elegirMetodo(pg, m);
      await pg.waitForTimeout(100);
      await ver("pos-metodo-" + m);
      if (m !== "Crédito") {
        await pg.fill("#pos-recibido", "1.00");
        await pg.waitForTimeout(80);
        await ver("pos-parcial"); // partial-payment button ("COLLECT $1.00 AND SAVE")
        await pg.fill("#pos-recibido", "99999.00");
        await pg.waitForTimeout(80);
        await ver("pos-cobrar-total");
      }
    }
    if (await pg.locator("[data-tipo=cotizacion]").count()) {
      await pg.click("[data-tipo=cotizacion]");
      await pg.waitForTimeout(120);
      await ver("pos-cotizacion");
      await pg.click("[data-tipo=venta]");
    }
    await elegirMetodo(pg, "Efectivo");
    await pg.fill("#pos-recibido", "5.00");
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal #vp-papel", { timeout: 5000 });
    await ver("recibo");
    await modal().locator("[data-papel='4']").click();
    await pg.waitForTimeout(150);
    await ver("recibo4");
    await pg.keyboard.press("Escape");
  });

  await attempt("venta", async () => {
    const vid = await pg.evaluate(
      () =>
        LP.datos
          .ventas()
          .filter((v: any) => v.estado !== "anulada" && !(v.entrega && v.entrega.entregadoEn))
          .pop().id
    );
    await go("ventas/" + vid);
    await ver("venta-detalle");
    for (const a of ["duplicar", "firma", "reimprimir", "anular"]) {
      const b = pg.locator(`button[data-a=${a}]`);
      if (await b.count()) {
        await b.first().click();
        await pg.waitForTimeout(200);
        await ver("venta-" + a);
        if (a === "anular" && (await pg.locator("#anular-motivo").count())) {
          await pg.fill("#anular-motivo", "test");
          await modal().locator(".modal-pie button").last().click();
        } else {
          await closeModals();
        }
      }
    }
  });

  await attempt("pagos", async () => {
    await go("pagos");
    const b = pg.locator("#contenido [data-cobrar], #contenido button[data-a=cobrar]");
    if (await b.count()) {
      await b.first().click();
      await pg.waitForTimeout(250);
      await ver("pago-modal");
      if (await pg.locator("[data-monto=saldo]").count()) {
        await pg.locator("[data-monto=saldo]").click();
        await pg.waitForTimeout(100);
        await ver("pago-saldo");
      }
      await modal().locator(".modal-pie button").last().click();
      await pg.waitForTimeout(400);
    }
    await go("pagos");
    await pg.locator("#contenido tr[data-pago]").first().click();
    await pg.waitForTimeout(250);
    await ver("pago-recibo");
    await pg.locator("button[data-a=anular]").first().click();
    await pg.waitForTimeout(200);
    await ver("pago-anular-confirmar");
    await modal().locator(".modal-pie button").last().click();
    await pg.waitForTimeout(300);
  });

  await attempt("entregas", async () => {
    for (const route of ["entregas", "entregas/chofer"]) {
      await go(route);
      for (const d of ["proximo", "hoy"]) {
        if (await pg.locator(`button[data-a=${d}]`).count()) {
          await pg.click(`button[data-a=${d}]`);
          await pg.waitForTimeout(250);
          await ver(route + "-" + d);
        }
      }
      for (const a of ["estado", "entregado", "no-entregado", "ver-firma", "ruta", "carga", "cobrar"]) {
        const b = pg.locator(`#contenido button[data-a=${a}]:not([disabled]):visible`);
        if (await b.count()) {
          await b.first().click();
          await pg.waitForTimeout(250);
          await ver(`${route}-${a}`);
          if (await pg.locator("#me-quien").count()) {
            await pg.fill("#me-quien", "Ramon");
            await modal().locator(".modal-pie button").last().click();
            await pg.waitForTimeout(400);
            await ver(route + "-entregado-ok");
          }
          await closeModals();
        }
      }
    }
  });

  await attempt("cliente", async () => {
    await go("clientes/nuevo");
    await pg.click("#cf-guardar");
    await pg.waitForTimeout(200);
    await ver("cliente-errores");
    await pg.fill("#cf-nombre", "Bodega Test");
    await pg.fill("#cf-telefono", "2155550142");
    await pg.fill("#cf-direccion", "100 Market St");
    await pg.click("#cf-guardar");
    await pg.waitForTimeout(400);
    await ver("cliente-guardado");
    await pg.locator("#contenido [data-a]").first().click();
    await pg.waitForTimeout(200);
    await ver("cliente-accion");
    await closeModals();
  });

  await attempt("producto", async () => {
    await go("catalogo/nuevo");
    await pg.fill("#pf-nombre", "Jugo Test");
    await pg.locator("#pf-tamanos input").fill("16 oz");
    await pg.keyboard.press("Enter");
    await pg.locator("#pf-sabores input").fill("Mango");
    await pg.keyboard.press("Enter");
    await pg.click("button[data-a=combinar]");
    await pg.waitForTimeout(200);
    await ver("producto-combinar");
    await pg.locator('#pf-var [data-i="0"][data-k="precio"]').fill("12.50");
    await pg.locator('#pf-var [data-i="0"][data-k="unidades"]').fill("12");
    await pg.locator('#pf-var button[data-a=sugerido][data-i="0"]').click();
    await pg.waitForTimeout(150);
    await ver("producto-sugerido");
    for (const a of ["aceptar-todos", "quitar-todos"]) {
      const b = pg.locator(`button[data-a=${a}]`);
      if (await b.count()) {
        await b.first().click();
        await pg.waitForTimeout(200);
        await ver("producto-" + a);
        await closeModals();
      }
    }
    await pg.click("button[data-a=guardar]");
    await pg.waitForTimeout(400);
    await ver("producto-guardado");
  });

  await attempt("inventario", async () => {
    await go("inventario");
    await pg.locator("#acciones-encabezado button[data-a=recibir]").click();
    await pg.waitForTimeout(200);
    await ver("inventario-recibir");
    await pg.click("#rm-agregar");
    await pg.fill("#ev-q", "coca");
    await pg.waitForTimeout(250);
    await modal().locator("[data-v]").first().click();
    await pg.waitForTimeout(150);
    await pg.locator('#rm-lineas [data-k="cajas"]').last().fill("5");
    await modal().locator(".modal-pie button").last().click();
    await pg.waitForTimeout(400);
    await ver("inventario-recibido");
  });

  await attempt("config", async () => {
    await go("config");
    const n = await pg.evaluate(() => document.querySelectorAll("#contenido section button[data-a]").length);
    for (let i = 0; i < n; i++) {
      await pg.evaluate(
        ([i, no]: [number, string]) => {
          const b = document.querySelectorAll("#contenido section button[data-a]")[i] as HTMLElement;
          if (b && !new RegExp(no, "i").test(b.textContent + b.dataset.a)) b.click();
        },
        [i, NO_CLICK + "|borrar|eliminar|salir"] as [number, string]
      );
      await pg.waitForTimeout(120);
      await ver(`config-boton${i}`);
      await closeModals();
    }
  });

  // 2) every screen by route
  const ids = await pg.evaluate(() => ({
    v: LP.datos
      .ventas()
      .slice(0, 3)
      .map((v: any) => v.id),
    c: LP.datos
      .clientes()
      .slice(0, 3)
      .map((c: any) => c.id),
    p: LP.datos
      .productos()
      .slice(0, 2)
      .map((p: any) => p.id),
    pg: LP.datos
      .pagos()
      .slice(0, 2)
      .map((p: any) => p.id),
  }));
  await go("config");
  const sections: string[] = await pg.evaluate(() =>
    [...document.querySelectorAll(".cfg-nav a.cfg-nav-item")].map((a) => a.getAttribute("href")!.slice(2))
  );
  let routes = [
    "inicio",
    "pos/nueva",
    "ventas",
    "reportes",
    "clientes",
    "clientes/nuevo",
    "catalogo",
    "catalogo/nuevo",
    "inventario",
    "entregas",
    "entregas/chofer",
    "pagos",
    "config",
    "plan",
    "cuenta",
    "config/importar-clientes",
    "config/importar-productos",
    ...sections,
  ];
  routes = routes.concat(
    ids.v.map((v: string) => "ventas/" + v),
    ids.c.map((c: string) => "clientes/" + c),
    [`clientes/${ids.c[1]}/editar`],
    ids.p.map((x: string) => "catalogo/" + x),
    ids.pg.map((x: string) => "pagos/recibo/" + x)
  );
  routes = routes.concat(
    ["existencias", "movimientos", "recibir", "ajustes", "conteo", "bajos"].map((t) => "inventario/" + t)
  );
  for (const r of routes) {
    await go(r);
    await ver(`${r}@${width}`);
    if (
      width > 800 &&
      !["ventas/", "clientes/", "catalogo/", "pagos/", "config/"].some((p) => r.startsWith(p)) &&
      clicks
    ) {
      // open what can be touched (windows, confirmations)
      const n = Math.min(await pg.evaluate((sel) => document.querySelectorAll(sel).length, CLICK_SELECTOR), clicks);
      for (let i = 0; i < n; i++) {
        if (await pg.evaluate((r) => location.hash !== "#/" + r, r)) await go(r);
        else await pg.evaluate(() => LP.ui.refrescar());
        await pg.waitForTimeout(100);
        const ok = await pg.evaluate(
          ([sel, i, no]) => {
            const e = document.querySelectorAll(sel as string)[i as number] as HTMLElement | undefined;
            if (!e) return false;
            const t = (e.textContent || "") + (e.getAttribute("aria-label") || "");
            if (
              new RegExp(no as string, "i").test(t) ||
              (e.tagName === "A" && !(e.getAttribute("href") || "").startsWith("#"))
            )
              return false;
            e.click();
            return true;
          },
          [CLICK_SELECTOR, i, NO_CLICK]
        );
        if (ok) {
          await pg.waitForTimeout(100);
          await ver(`${r}#clic${i}@${width}`);
        }
      }
    }
  }
  step(`${width} px: ${routes.length} pantallas recorridas (rutas, secciones de Configuración, fichas, ventanas)`);

  // 3) the notices (toasts) that appeared during the whole tour
  for (let t of (await pg.evaluate(() => (window as any).__toasts)) as string[]) {
    t = withoutData(t);
    if (SPANISH_WORDS_ONE.test(t)) find("AVISO: " + t.slice(0, 100), `toast@${width}`);
  }
  await ctx.close();
  const bad = [...findings.entries()].map(([k, v]) => [k, [...v].sort().slice(0, 3)] as [string, string[]]);
  assert.ok(
    !bad.length,
    `texto en español en la interfaz en inglés a ${width} px:\n    ` +
      bad
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .slice(0, 25)
        .map(([k, v]) => `${JSON.stringify(k)}  ← ${JSON.stringify(v)}`)
        .join("\n    ")
  );
  assert.ok(!errors.length, JSON.stringify(errors.slice(0, 5)));
  step(
    `${width} px: flujos (punto de venta, cobro, recibo, venta, pago, entrega, cliente, producto, inventario, configuración) y avisos, sin español`
  );
}

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step: Paso = (t) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const errors: string[] = [];

  // ---------------- A) the app without sign-in ----------------
  let ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;"
  );
  await rutasFotos(ctx);
  let pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(m.text());
  });
  pg.on("pageerror", (e) => errors.push(String(e)));
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  assert.equal(await pg.evaluate(() => sessionStorage.getItem("routero:anon:idioma")), null);
  assert.equal(await pg.evaluate(() => LP.i18n.idioma()), "en");
  assert.equal(await pg.evaluate(() => document.documentElement.lang), "en");
  assert.ok((await pg.title()).endsWith("· Sales"), await pg.title());
  step("Sin haber elegido nada, la app arranca en inglés (idioma 'en', <html lang>, título)");

  const withoutSpanish = async (screen: string): Promise<string> => {
    await pg.evaluate((r) => {
      location.hash = "#/" + r;
    }, screen);
    await pg.waitForTimeout(350);
    const txt: string = await pg.evaluate(() => document.body.innerText);
    const bad = [...txt.matchAll(SPANISH)].map((m) => m[1]);
    assert.ok(!bad.length, `texto en español en inglés (${screen}): ${pyList([...new Set(bad)].sort())}`);
    return txt;
  };

  await withoutSpanish("inicio");
  assert.ok(
    (await pg.evaluate(() => LP.t("app.1"))) === "Home" &&
      (await pg.evaluate(() => document.querySelector<HTMLElement>("#nav-lateral")!.innerText)).includes("Home")
  );
  const menu: (string | null)[] = await pg.evaluate(() =>
    [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent)
  );
  assert.deepEqual(menu.slice(0, 2), ["Home", "Point of Sale"], JSON.stringify(menu));
  await pg.screenshot({ path: path.join(CAP, `${name}-idioma-en-inicio.png`) });
  step(`Inicio en inglés: menú ${pyList(menu.slice(0, 3))}…, sin palabras en español`);

  // a complete sale through the interface (own customer and product, so it works the same with the generic seed)
  await pg.evaluate(() => {
    LP.datos.guardarCliente({ nombre: "Bodega Test", direccion: "1 Main St", telefono: "2155550101", zona: "Centro" });
    LP.datos.guardarProducto({
      nombre: "Test Juice",
      categoria: "General",
      aplicaSodaTax: false,
      activo: true,
      variantes: [
        {
          tamano: "16 oz",
          sabor: "Mango",
          unidades: 12,
          precio: 2000,
          existencias: 50,
          minimo: 0,
          activo: true,
          sinPrecio: false,
        },
      ],
    });
  });
  await pg.evaluate(() => {
    location.hash = "#/pos/nueva";
  });
  await pg.waitForSelector("#pos-btn-cliente");
  await withoutSpanish("pos/nueva");
  await pg.click("#pos-btn-cliente");
  await pg.fill("#bc-q", "Bodega Test");
  await pg.waitForTimeout(300);
  await pg.locator(".modal [data-id]").first().click();
  await pg.fill("#pos-q", "Test Juice");
  await pg.waitForTimeout(300);
  await pg.locator(".renglon-var", { hasText: "Test Juice" }).first().click();
  await pg.locator(".modal #sv-agregar").click();
  await pg.waitForTimeout(200);
  const txt: string = await pg.evaluate(() => document.body.innerText);
  assert.ok(
    ![...txt.matchAll(SPANISH)].length,
    pyList([...new Set([...txt.matchAll(SPANISH)].map((m) => m[1]))].sort())
  );
  await elegirMetodo(pg, "Efectivo");
  await pg.fill("#pos-recibido", "100.00");
  await pg.screenshot({ path: path.join(CAP, `${name}-idioma-en-pos.png`) });
  await pg.click("#pos-cobrar");
  await pg.waitForSelector(".modal #vp-papel");
  const paper = await pg.innerText("#vp-papel");
  assert.ok(paper.includes("Customer signature") && paper.includes("Payments:"), paper);
  // the header and footer are company text (data), not app text: the receipt labels are looked at
  assert.ok(
    !/PAGADO|Vendedor|Zona:|Entrega:|Fecha:|Pagos:|Cambio:|Recibido:|Saldo:|Firma del cliente|Artículos/.test(paper),
    "recibo con español: " + paper
  );
  assert.ok(
    /[A-Z][a-z]{2} \d{1,2}, 2\d{3}\s+\d{1,2}:\d\d [AP]M/.test(paper),
    "fecha del recibo en inglés (Nov 12, 2026  5:35 PM): " + paper.slice(0, 200)
  );
  assert.ok(paper.includes("$") && paper.includes("Cash"), paper);
  await pg.screenshot({ path: path.join(CAP, `${name}-idioma-en-recibo.png`) });
  step(
    "POS y recibo de la venta en inglés: etiquetas Customer signature, Cash, fecha Nov 12, 2026  5:35 PM, sin español"
  );
  await pg.keyboard.press("Escape");

  // formats per language
  let f: Record<string, string> = await pg.evaluate(() => ({
    d: LP.util.dinero(123456),
    dn: LP.util.dinero(-100),
    h: LP.util.hora("2026-11-12T17:35:00"),
    l: LP.util.fechaLarga("2026-11-12"),
    c: LP.util.fechaCorta("2026-11-12"),
    num: LP.i18n.numero(1234567.5),
  }));
  assert.deepEqual(
    f,
    { d: "$1,234.56", dn: "-$1.00", h: "5:35 PM", l: "Thursday 11/12/2026", c: "11/12/2026", num: "1,234,567.5" },
    JSON.stringify(f)
  );
  step(`Formatos en inglés: ${f.d}, ${f.h}, ${f.l}, ${f.num}`);

  // switch to Spanish from Settings
  await pg.evaluate(() => {
    location.hash = "#/config/idioma";
  });
  await pg.waitForSelector("#ci-idioma");
  assert.deepEqual(
    await pg.evaluate(() =>
      [...document.querySelectorAll("#ci-idioma option")].map(
        (o) => (o as HTMLOptionElement).value + ":" + o.textContent
      )
    ),
    ["en:English", "es:Español"]
  );
  await pg.selectOption("#ci-idioma", "es");
  await pg.waitForTimeout(500);
  // local mode (no session): the choice lives in this tab's sessionStorage, never in localStorage
  assert.equal(await pg.evaluate(() => sessionStorage.getItem("routero:anon:idioma")), '"es"');
  assert.equal(await pg.evaluate(() => localStorage.length), 0);
  assert.ok(
    (await pg.evaluate(() => document.documentElement.lang)) === "es" && (await pg.title()).endsWith("· Ventas"),
    await pg.title()
  );
  const menuEs: (string | null)[] = await pg.evaluate(() =>
    [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent)
  );
  assert.deepEqual(menuEs.slice(0, 2), ["Inicio", "Punto de Venta"], JSON.stringify(menuEs));
  await pg.evaluate(() => {
    location.hash = "#/ventas";
  });
  await pg.waitForTimeout(300);
  f = await pg.evaluate(() => ({
    d: LP.util.dinero(123456),
    h: LP.util.hora("2026-11-12T17:35:00"),
    l: LP.util.fechaLarga("2026-11-12"),
  }));
  assert.deepEqual(f, { d: "$1,234.56", h: "5:35 p.m.", l: "Jueves 11/12/2026" }, JSON.stringify(f));
  step(
    `Configuración → Language / Idioma → Español: menú ${pyList(menuEs.slice(0, 2))}, título, <html lang> y formatos (5:35 p.m., Jueves)`
  );
  // the sales already made show the payment in Spanish (the data is always stored the same)
  const v = await pg.evaluate(() => LP.datos.ventas()[0]);
  assert.ok(v && v.cliente.nombre === "Bodega Test");
  await pg.evaluate((id) => {
    location.hash = "#/ventas/" + id;
  }, v.id);
  await pg.waitForTimeout(400);
  assert.ok((await pg.evaluate(() => document.body.innerText)).includes("Efectivo"));
  assert.ok(
    (
      await pg.evaluate(() =>
        LP.datos.ventas()[0].pagos ? JSON.stringify(LP.datos.pagos()) : JSON.stringify(LP.datos.pagos())
      )
    ).indexOf('"Efectivo"') >= 0
  );
  step("El dato guardado sigue en español (metodo 'Efectivo') y se ve traducido según el idioma");

  // it persists on reload and can go back to English
  await pg.reload();
  await pg.waitForSelector("body.listo");
  assert.ok((await pg.evaluate(() => LP.i18n.idioma())) === "es" && (await pg.title()).endsWith("· Ventas"));
  await pg.evaluate(() => {
    location.hash = "#/config/idioma";
  });
  await pg.waitForSelector("#ci-idioma");
  await pg.selectOption("#ci-idioma", "en");
  await pg.waitForTimeout(400);
  assert.ok((await pg.evaluate(() => LP.i18n.idioma())) === "en" && (await pg.title()).endsWith("· Sales"));
  step("La elección persiste al recargar en la misma pestaña (sessionStorage) y se puede volver a inglés");
  await ctx.close();

  // ---------------- A2) full tour in English: no Spanish (iPad and phone) ----------------
  await englishWalkthrough(nav, url, 1194, step);
  await englishWalkthrough(nav, url, 390, step, 0);

  // ---------------- B) sign-in screen (Routero mode, simulated Supabase) ----------------
  const users = { "dueno@x.com": { clave: "clave1234", nombre: "Dora" } };
  const fake = new L.Falso(users, {
    "dueno@x.com": [{ empresa_id: "e-1", empresa: "Empresa Uno", rol: "dueno", marca: { nombre: "Empresa Uno" } }],
  });
  const newOne = await L.nuevo(nav, fake);
  ctx = newOne.ctx;
  const pg2 = newOne.pg;
  await pg2.goto(url);
  await pg2.waitForSelector("#lg-correo");
  // L.nuevo() sets Spanish by default (like the other tours): here it starts from English, the app's default value
  await pg2.evaluate(() => sessionStorage.setItem("routero:anon:idioma", '"en"'));
  await pg2.reload();
  await pg2.waitForFunction(
    () => document.querySelector(".login-titulo") && document.querySelector(".login-titulo")!.textContent === "Sign in"
  );
  assert.equal(await pg2.evaluate(() => document.querySelector(".login-titulo")!.textContent), "Sign in");
  assert.deepEqual(
    await pg2.evaluate(() =>
      [...document.querySelectorAll("#lg-idioma option")].map((o) => (o as HTMLOptionElement).value)
    ),
    ["en", "es"]
  );
  assert.ok((await pg2.title()).endsWith("Sales"));
  await pg2.selectOption("#lg-idioma", "es");
  await pg2.waitForTimeout(400);
  assert.equal(await pg2.evaluate(() => document.querySelector(".login-titulo")!.textContent), "Entrar");
  assert.ok(
    (await pg2.evaluate(() => sessionStorage.getItem("routero:anon:idioma"))) === '"es"' &&
      (await pg2.title()).endsWith("Ventas")
  );
  assert.equal(await pg2.evaluate(() => (document.querySelector("#lg-idioma") as HTMLSelectElement).value), "es");
  await pg2.reload();
  await pg2.waitForSelector("#lg-correo");
  assert.equal(await pg2.evaluate(() => document.querySelector(".login-titulo")!.textContent), "Entrar");
  await pg2.screenshot({ path: path.join(CAP, `${name}-idioma-login-es.png`) });
  step("Pantalla de entrada: selector EN/ES (arranca en 'Sign in'; elegir Español → 'Entrar', persiste al recargar)");
  await ctx.close();
  assert.ok(!errors.length, JSON.stringify(errors.slice(0, 5)));
  step("0 errores de consola");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const which = args.length ? args : ["index", "dist"];
  const routes: Record<string, string> = { index: rutaIndex(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const c of which) {
    console.log(`\n== idioma: ${routes[c]} ==`);
    try {
      await run(c, "file://" + routes[c], nav);
      console.log("  OK");
    } catch (e) {
      failures += 1;
      console.log(`  FALLA: ${msg(e)}`);
      console.error(e);
    }
  }
  await nav.close();
  console.log("\n" + (!failures ? "TODO EN VERDE" : `${failures} con fallas`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
