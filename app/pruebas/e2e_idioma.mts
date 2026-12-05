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
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the pilot's real catalog as fixture (privado/la-popular/)

declare const LP: any; // page global of the app

const RAIZ = L.RAIZ;
const CAP = path.join(RAIZ, "pruebas", "capturas");
fs.mkdirSync(CAP, { recursive: true });

// Python's \b is Unicode-aware, JavaScript's is ASCII-only: these lookarounds are the Python word boundary.
const B_INI = "(?<![\\p{L}\\p{N}_])";
const B_FIN = "(?![\\p{L}\\p{N}_])";

// Words that in an English screen give away untranslated text (user data, such as product names, is not looked at)
const ESPANOL = new RegExp(
  B_INI +
    "(Cargando|Guardar|Cancelar|Cliente|Clientes|Ventas|Inicio|Configuración|Catálogo|Entregas|Pagos|Existencias|" +
    "Buscar|Agregar|Nuevo|Nueva|Borrar|Imprimir|Vender|Cobrar|Saldo|Fecha|Teléfono|Dirección|Precio|Notas?|" +
    "Pendiente|Pagado|Efectivo|Gracias|compra|hoy|ticket abierto|No hay|Elija|Escriba|Seleccione)" +
    B_FIN,
  "gu"
);

// ---------------------------------------------------------------------------------------------------------------------------------
// Full tour in English: no screen, window, notice (toast), tooltip or placeholder may carry Spanish words.
// The invented test material is used (cargarDemo with a fixed seed) and the USER's data is IGNORED (product, customer,
// category, zone, truck, customer type names, company name); the generic customer CL-0000 is NOT ignored: it is shown translated.
// ---------------------------------------------------------------------------------------------------------------------------------
const PALABRAS_ES =
  "de|del|para|ninguna|ninguno|presentaci[oó]n|presentaciones|activos|activas|cotizaci[oó]n|cotizaciones|cobrar|cobro|cobros|" +
  "entregado|entregada|entregados|entregadas|entregas|guardar|guardado|guardada|cliente|clientes|venta|ventas|parada|paradas|" +
  "pago|pagos|hoy|ma[nñ]ana|hace|desde|nuevo|nueva|cancelar|aceptar|borrar|eliminar|editar|buscar|agregar|saldo|precio|precios|" +
  "fecha|d[ií]as?|s[ií]|m[aá]s|est[aá]|hay|por|los|las|con|sin|una|que|pagado|pagada|pendientes?|efectivo|cr[eé]dito|p[uú]blico|" +
  "configuraci[oó]n|cat[aá]logo|existencias|tel[eé]fono|direcci[oó]n|nombre|zona|zonas|ruta|chofer|vendedor|imprimir|recibo|firma|" +
  "pedido|pedidos|art[ií]culos?|cuenta|empresa|inicio|elija|escriba|seleccione|cargando|gracias|compra|usted|copia|filas|pulgadas|" +
  "sabor|sabores|movimientos?|todos|todas|volver|siguiente|anterior|descuento|cantidad|caja|cajas|presentaci[oó]n|gu[ií]a";
const ESPANOL_PALABRAS = new RegExp(B_INI + "(?:" + PALABRAS_ES + ")" + B_FIN, "giu");
const ESPANOL_PALABRAS_UNA = new RegExp(B_INI + "(?:" + PALABRAS_ES + ")" + B_FIN, "iu");

const JS_TEXTO_VISIBLE = () => {
  const t = document.body.innerText;
  const at = [...document.querySelectorAll("[title],[placeholder],[aria-label],[alt]")].flatMap((e) =>
    ["title", "placeholder", "aria-label", "alt"].map((a) => e.getAttribute(a)).filter(Boolean)
  );
  const op = [...document.querySelectorAll("option")].map((o) => o.textContent);
  return t + "\n" + at.join("\n") + "\n" + op.join("\n");
};
const JS_DATOS_USUARIO = () => {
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
const CLICK_SEL =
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
async function recorridoIngles(nav: Browser, url: string, ancho: number, paso: Paso, clics = 10): Promise<void> {
  const hallazgos = new Map<string, Set<string>>();
  const errores: string[] = [];
  const hallar = (k: string, donde: string): void => {
    if (!hallazgos.has(k)) hallazgos.set(k, new Set());
    hallazgos.get(k)!.add(donde);
  };
  const ctx = await nav.newContext({ viewport: { width: ancho, height: ancho > 800 ? 834 : 844 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true; window.LP_SEMILLA_EJEMPLO = 4242;"
  );
  await rutasFotos(ctx);
  const pg = await ctx.newPage();
  pg.on("pageerror", (e) => errores.push(String(e)));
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
  const ignorar = (await pg.evaluate(JS_DATOS_USUARIO)).sort((a: string, b: string) => b.length - a.length);
  const sinDatos = (t: string): string => {
    for (const nom of ignorar) t = t.split(nom).join(" ");
    return t;
  };

  const ver = async (donde: string): Promise<void> => {
    const txt = sinDatos(await pg.evaluate(JS_TEXTO_VISIBLE));
    for (const linea of txt.split("\n")) {
      for (const _m of linea.matchAll(ESPANOL_PALABRAS)) {
        hallar(linea.trim().slice(0, 100), donde);
      }
    }
  };

  const ir = async (r: string): Promise<void> => {
    await pg.evaluate((r) => {
      LP.ui.cerrarModales();
      location.hash = "#/" + r;
    }, r);
    await pg.waitForTimeout(300);
  };

  const modal = () => pg.locator(".modal").last();
  const cerrarModales = () => pg.evaluate(() => LP.ui.cerrarModales());

  const intento = async (nombre: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      hallar(`(el recorrido no pudo hacer: ${nombre}: ${msg(e).slice(0, 80).replace(/\n/g, " ")})`, nombre);
    }
    try {
      await pg.waitForTimeout(120);
      await ver(`${nombre}@${ancho}`);
    } catch {
      // same as Python: a failed look is ignored
    }
  };

  // 1) flows that change state: point of sale, payment, receipt, sale, payment, delivery, customer, product, inventory
  await intento("pos", async () => {
    await ir("pos/nueva");
    await pg.click("#pos-btn-cliente");
    await pg.waitForTimeout(150);
    await ver("pos-buscar-cliente");
    await pg.fill("#bc-q", "zzzz");
    await pg.waitForTimeout(200);
    await ver("pos-buscar-cliente-vacio");
    await pg.fill("#bc-q", "Pizzaria");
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

  await intento("venta", async () => {
    const vid = await pg.evaluate(
      () =>
        LP.datos
          .ventas()
          .filter((v: any) => v.estado !== "anulada" && !(v.entrega && v.entrega.entregadoEn))
          .pop().id
    );
    await ir("ventas/" + vid);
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
          await cerrarModales();
        }
      }
    }
  });

  await intento("pagos", async () => {
    await ir("pagos");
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
    await ir("pagos");
    await pg.locator("#contenido tr[data-pago]").first().click();
    await pg.waitForTimeout(250);
    await ver("pago-recibo");
    await pg.locator("button[data-a=anular]").first().click();
    await pg.waitForTimeout(200);
    await ver("pago-anular-confirmar");
    await modal().locator(".modal-pie button").last().click();
    await pg.waitForTimeout(300);
  });

  await intento("entregas", async () => {
    for (const ruta of ["entregas", "entregas/chofer"]) {
      await ir(ruta);
      for (const d of ["proximo", "hoy"]) {
        if (await pg.locator(`button[data-a=${d}]`).count()) {
          await pg.click(`button[data-a=${d}]`);
          await pg.waitForTimeout(250);
          await ver(ruta + "-" + d);
        }
      }
      for (const a of ["estado", "entregado", "no-entregado", "ver-firma", "ruta", "carga", "cobrar"]) {
        const b = pg.locator(`#contenido button[data-a=${a}]:not([disabled]):visible`);
        if (await b.count()) {
          await b.first().click();
          await pg.waitForTimeout(250);
          await ver(`${ruta}-${a}`);
          if (await pg.locator("#me-quien").count()) {
            await pg.fill("#me-quien", "Ramon");
            await modal().locator(".modal-pie button").last().click();
            await pg.waitForTimeout(400);
            await ver(ruta + "-entregado-ok");
          }
          await cerrarModales();
        }
      }
    }
  });

  await intento("cliente", async () => {
    await ir("clientes/nuevo");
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
    await cerrarModales();
  });

  await intento("producto", async () => {
    await ir("catalogo/nuevo");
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
        await cerrarModales();
      }
    }
    await pg.click("button[data-a=guardar]");
    await pg.waitForTimeout(400);
    await ver("producto-guardado");
  });

  await intento("inventario", async () => {
    await ir("inventario");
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

  await intento("config", async () => {
    await ir("config");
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
      await cerrarModales();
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
  await ir("config");
  const secciones: string[] = await pg.evaluate(() =>
    [...document.querySelectorAll(".cfg-nav a.cfg-nav-item")].map((a) => a.getAttribute("href")!.slice(2))
  );
  let rutas = [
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
    ...secciones,
  ];
  rutas = rutas.concat(
    ids.v.map((v: string) => "ventas/" + v),
    ids.c.map((c: string) => "clientes/" + c),
    [`clientes/${ids.c[1]}/editar`],
    ids.p.map((x: string) => "catalogo/" + x),
    ids.pg.map((x: string) => "pagos/recibo/" + x)
  );
  rutas = rutas.concat(
    ["existencias", "movimientos", "recibir", "ajustes", "conteo", "bajos"].map((t) => "inventario/" + t)
  );
  for (const r of rutas) {
    await ir(r);
    await ver(`${r}@${ancho}`);
    if (
      ancho > 800 &&
      !["ventas/", "clientes/", "catalogo/", "pagos/", "config/"].some((p) => r.startsWith(p)) &&
      clics
    ) {
      // open what can be touched (windows, confirmations)
      const n = Math.min(await pg.evaluate((sel) => document.querySelectorAll(sel).length, CLICK_SEL), clics);
      for (let i = 0; i < n; i++) {
        if (await pg.evaluate((r) => location.hash !== "#/" + r, r)) await ir(r);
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
          [CLICK_SEL, i, NO_CLICK]
        );
        if (ok) {
          await pg.waitForTimeout(100);
          await ver(`${r}#clic${i}@${ancho}`);
        }
      }
    }
  }
  paso(`${ancho} px: ${rutas.length} pantallas recorridas (rutas, secciones de Configuración, fichas, ventanas)`);

  // 3) the notices (toasts) that appeared during the whole tour
  for (let t of (await pg.evaluate(() => (window as any).__toasts)) as string[]) {
    t = sinDatos(t);
    if (ESPANOL_PALABRAS_UNA.test(t)) hallar("AVISO: " + t.slice(0, 100), `toast@${ancho}`);
  }
  await ctx.close();
  const malos = [...hallazgos.entries()].map(([k, v]) => [k, [...v].sort().slice(0, 3)] as [string, string[]]);
  assert.ok(
    !malos.length,
    `texto en español en la interfaz en inglés a ${ancho} px:\n    ` +
      malos
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .slice(0, 25)
        .map(([k, v]) => `${JSON.stringify(k)}  ← ${JSON.stringify(v)}`)
        .join("\n    ")
  );
  assert.ok(!errores.length, JSON.stringify(errores.slice(0, 5)));
  paso(
    `${ancho} px: flujos (punto de venta, cobro, recibo, venta, pago, entrega, cliente, producto, inventario, configuración) y avisos, sin español`
  );
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso: Paso = (t) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const errores: string[] = [];

  // ---------------- A) the app without sign-in ----------------
  let ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;"
  );
  await rutasFotos(ctx);
  let pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errores.push(m.text());
  });
  pg.on("pageerror", (e) => errores.push(String(e)));
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  assert.equal(await pg.evaluate(() => sessionStorage.getItem("routero:anon:idioma")), null);
  assert.equal(await pg.evaluate(() => LP.i18n.idioma()), "en");
  assert.equal(await pg.evaluate(() => document.documentElement.lang), "en");
  assert.ok((await pg.title()).endsWith("· Sales"), await pg.title());
  paso("Sin haber elegido nada, la app arranca en inglés (idioma 'en', <html lang>, título)");

  const sinEspanol = async (pantalla: string): Promise<string> => {
    await pg.evaluate((r) => {
      location.hash = "#/" + r;
    }, pantalla);
    await pg.waitForTimeout(350);
    const txt: string = await pg.evaluate(() => document.body.innerText);
    const malos = [...txt.matchAll(ESPANOL)].map((m) => m[1]);
    assert.ok(!malos.length, `texto en español en inglés (${pantalla}): ${pyList([...new Set(malos)].sort())}`);
    return txt;
  };

  await sinEspanol("inicio");
  assert.ok(
    (await pg.evaluate(() => LP.t("app.1"))) === "Home" &&
      (await pg.evaluate(() => document.querySelector<HTMLElement>("#nav-lateral")!.innerText)).includes("Home")
  );
  const menu: (string | null)[] = await pg.evaluate(() =>
    [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent)
  );
  assert.deepEqual(menu.slice(0, 2), ["Home", "Point of Sale"], JSON.stringify(menu));
  await pg.screenshot({ path: path.join(CAP, `${nombre}-idioma-en-inicio.png`) });
  paso(`Inicio en inglés: menú ${pyList(menu.slice(0, 3))}…, sin palabras en español`);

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
  await sinEspanol("pos/nueva");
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
    ![...txt.matchAll(ESPANOL)].length,
    pyList([...new Set([...txt.matchAll(ESPANOL)].map((m) => m[1]))].sort())
  );
  await elegirMetodo(pg, "Efectivo");
  await pg.fill("#pos-recibido", "100.00");
  await pg.screenshot({ path: path.join(CAP, `${nombre}-idioma-en-pos.png`) });
  await pg.click("#pos-cobrar");
  await pg.waitForSelector(".modal #vp-papel");
  const papel = await pg.innerText("#vp-papel");
  assert.ok(papel.includes("Customer signature") && papel.includes("Payments:"), papel);
  // the header and footer are company text (data), not app text: the receipt labels are looked at
  assert.ok(
    !/PAGADO|Vendedor|Zona:|Entrega:|Fecha:|Pagos:|Cambio:|Recibido:|Saldo:|Firma del cliente|Artículos/.test(papel),
    "recibo con español: " + papel
  );
  assert.ok(
    /[A-Z][a-z]{2} \d{1,2}, 2\d{3}\s+\d{1,2}:\d\d [AP]M/.test(papel),
    "fecha del recibo en inglés (Nov 12, 2026  5:35 PM): " + papel.slice(0, 200)
  );
  assert.ok(papel.includes("$") && papel.includes("Cash"), papel);
  await pg.screenshot({ path: path.join(CAP, `${nombre}-idioma-en-recibo.png`) });
  paso(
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
  paso(`Formatos en inglés: ${f.d}, ${f.h}, ${f.l}, ${f.num}`);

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
  paso(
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
  paso("El dato guardado sigue en español (metodo 'Efectivo') y se ve traducido según el idioma");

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
  paso("La elección persiste al recargar en la misma pestaña (sessionStorage) y se puede volver a inglés");
  await ctx.close();

  // ---------------- A2) full tour in English: no Spanish (iPad and phone) ----------------
  await recorridoIngles(nav, url, 1194, paso);
  await recorridoIngles(nav, url, 390, paso, 0);

  // ---------------- B) sign-in screen (Routero mode, simulated Supabase) ----------------
  const usuarios = { "dueno@x.com": { clave: "clave1234", nombre: "Dora" } };
  const falso = new L.Falso(usuarios, {
    "dueno@x.com": [{ empresa_id: "e-1", empresa: "Empresa Uno", rol: "dueno", marca: { nombre: "Empresa Uno" } }],
  });
  const nuevo = await L.nuevo(nav, falso);
  ctx = nuevo.ctx;
  const pg2 = nuevo.pg;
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
  await pg2.screenshot({ path: path.join(CAP, `${nombre}-idioma-login-es.png`) });
  paso("Pantalla de entrada: selector EN/ES (arranca en 'Sign in'; elegir Español → 'Entrar', persiste al recargar)");
  await ctx.close();
  assert.ok(!errores.length, JSON.stringify(errores.slice(0, 5)));
  paso("0 errores de consola");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cuales = args.length ? args : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const c of cuales) {
    console.log(`\n== idioma: ${rutas[c]} ==`);
    try {
      await correr(c, "file://" + rutas[c], nav);
      console.log("  OK");
    } catch (e) {
      fallas += 1;
      console.log(`  FALLA: ${msg(e)}`);
      console.error(e);
    }
  }
  await nav.close();
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
