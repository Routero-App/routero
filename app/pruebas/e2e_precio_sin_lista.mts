/*
  pruebas/e2e_precio_sin_lista.mts — Price alert for a presentation WITHOUT list price (Playwright + Chrome).
  Like e2e_login.mts: EVERY call to Supabase is answered by a fake server; nothing leaves the machine.
  Usage: node pruebas/e2e_precio_sin_lista.mts [index|dist]
  Cases (in Spanish and in English):
   - a profile WITHOUT venta:cambiar_precio sells a product that has no list price (and no special price for the customer): the price
     field is editable, the warning shows on the picker, on the line and before confirming, confirming is blocked while the price is 0 or
     empty, and the sale is confirmed once a price is typed; the alert is already on the sale before the server answers
   - a priced product stays fixed for that profile; a customer's special price on the unpriced product is fixed too
   - the receipt shows no internal alert
   - the owner (another device) sees the badge in the sales list, the filter, the sale detail and the marked line
   - against the server BEFORE the migration (answers 42501): the sale is rejected with the usual message and stays on the device
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";
import { elegirMetodo, editarLinea } from "./pos_ayuda.mts";

declare const LP: any; // page global of the app

const RAIZ = L.RAIZ;
const EMP = "e0000000-0000-4000-8000-000000000001";
const P1 = "b0000000-0000-4000-8000-000000000001";
const V_LISTA = "d0000000-0000-4000-8000-000000000001"; // has a list price
const V_SIN = "d0000000-0000-4000-8000-000000000003"; // has NO list price
const C1 = "c0000000-0000-4000-8000-000000000001"; // no special prices
const C2 = "c0000000-0000-4000-8000-000000000002"; // special price on V_SIN
const BASICO = [
  "ver:inicio",
  "ver:pos",
  "ver:ventas",
  "ver:clientes",
  "ver:catalogo",
  "venta:crear",
  "cobro:registrar",
];
const DUENO = [...BASICO, "venta:cambiar_precio", "venta:anular", "clientes:editar", "catalogo:editar", "ventas:todas"];

const TEXTOS: Record<string, Record<string, string>> = {
  es: {
    linea: "Este producto no tiene precio de lista. Usted está fijando el precio; el dueño podrá verlo.",
    caja: "Alerta de precio: sin precio de lista en",
    insignia: "Alerta de precio",
    falta: "Falta el precio de:",
    detalle: "Alerta de precio: quien vendió fijó el precio de un producto que no tiene precio de lista.",
    rechazo: "sin permiso para cambiar precio",
  },
  en: {
    linea: "This product has no list price. You are setting the price; the owner will be able to see it.",
    caja: "Price alert: no list price for",
    insignia: "Price alert",
    falta: "Missing price for:",
    detalle: "Price alert: the seller set the price of a product that has no list price.",
    rechazo: "sin permiso para cambiar precio",
  },
};

function perfil(pid: string, nombre: string, permisos: string[], alcance: string): L.Json {
  return {
    id: pid,
    version: 1,
    nombre,
    color: "#336699",
    permisos,
    alcance_ventas: alcance,
    pantalla_inicial: "inicio",
    plantilla: null,
    en_uso: 1,
  };
}

/** The fake server with a catalogue (one priced and one unpriced presentation), two customers, and the price rule of the migration. */
class FalsoPrecio extends L.Falso {
  rev = 0;
  filas: L.Json[] = [];
  ticket = 0;
  viejo = false;
  sin_red = false;

  constructor(usuarios: Record<string, L.Usuario>, membresias: Record<string, L.Membresia[]>) {
    super(usuarios, membresias);
    this.poner("productos", P1, {
      version: 1,
      datos: { nombre: "Producto de prueba", activo: true, categoria: "General" },
    });
    this.poner("variantes", V_LISTA, {
      version: 1,
      producto_id: P1,
      precio_centavos: 1000,
      activo: true,
      datos: { tamano: "Con lista", sabor: "", unidades: 1 },
    });
    this.poner("variantes", V_SIN, {
      version: 1,
      producto_id: P1,
      precio_centavos: null,
      activo: true,
      datos: { tamano: "Sin lista", sabor: "", unidades: 1 },
    });
    this.poner("clientes", C1, {
      version: 1,
      datos: { nombre: "Tienda Uno", direccion: "Calle 1", telefono: "2155550100" },
    });
    this.poner("clientes", C2, {
      version: 1,
      datos: {
        nombre: "Tienda Dos",
        direccion: "Calle 2",
        telefono: "2155550101",
        precios_especiales: { [V_SIN]: 500 },
      },
    });
  }

  poner(entidad: string, id: string, fila: L.Json): void {
    this.rev += 1;
    this.filas.push({ entidad, id, revision: this.rev, baja: false, fila: { ...fila, id, revision: this.rev } });
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const ruta = req
      .url()
      .replace(/^https:\/\/[^/]+/, "")
      .split("?")[0];
    const fn = ruta.split("/").at(-1) as string;
    if (this.sin_red && req.method() !== "OPTIONS" && ruta.startsWith("/rest/v1/rpc/"))
      return route.abort("internetdisconnected");
    if (
      req.method() !== "OPTIONS" &&
      ruta.startsWith("/rest/v1/rpc/") &&
      (fn === "routero_cambios_desde" ||
        fn === "routero_sync_compacto" ||
        fn === "routero_filas" ||
        fn === "routero_venta_confirmar")
    ) {
      const h: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers())) h[k.toLowerCase()] = v;
      let cuerpo: L.Json = {};
      try {
        cuerpo = JSON.parse(req.postData() || "{}");
      } catch {
        /* body is not JSON: treated as empty */
      }
      this.llamadas.push([req.method(), ruta, cuerpo, req.url()]);
      const correo = this.correo_de(h) as string;
      const ok = (d: L.Json, st = 200) =>
        route.fulfill({
          status: st,
          headers: { ...L.CORS, "content-type": "application/json" },
          body: JSON.stringify(d),
        });
      if (fn === "routero_cambios_desde") {
        const cambios = this.filas.filter((f) => f["revision"] > cuerpo["p_revision"]);
        return ok({ estado: "ok", revision: this.rev, hay_mas: false, cambios });
      }
      if (fn === "routero_filas") {
        const ids = (cuerpo["p_ids"] ?? []) as string[];
        const cambios = this.filas.filter((f) => f["entidad"] === cuerpo["p_entidad"] && ids.includes(f["id"]));
        return ok({ estado: "ok", revision: this.rev, hay_mas: false, cambios });
      }
      if (fn === "routero_sync_compacto") {
        // first sync in one page: every stored row (no sales in this fake), the snapshot revision, no next page
        return ok({
          estado: "ok",
          tope: this.rev,
          corte: new Date().toISOString(),
          cambios: cuerpo["p_modo"] === "inicial" ? this.filas : [],
          siguiente: null,
        });
      }
      return this.confirmar_venta(cuerpo["p_venta"], correo, ok);
    }
    return super.manejar(route, req);
  }

  /** The rule of 20261126000200 (this.viejo = the server before that migration). */
  confirmar_venta(v: L.Json, correo: string, ok: (d: L.Json, st?: number) => Promise<void>): Promise<void> {
    const cambia = this.membresias[correo][0]["perfil"]["permisos"].includes("venta:cambiar_precio");
    const esp: Record<string, number> = Object.fromEntries(
      this.filas
        .filter((f) => f["entidad"] === "clientes")
        .map((f) => [f["id"], f["fila"]["datos"]["precios_especiales"] ?? {}])
    )[v["cliente_id"]];
    const listas: Record<string, number | null> = Object.fromEntries(
      this.filas.filter((f) => f["entidad"] === "variantes").map((f) => [f["id"], f["fila"]["precio_centavos"]])
    );
    const origenes: Record<string, string> = {};
    let sub = 0;
    for (const l of v["lineas"]) {
      const lista = listas[l["variante_id"]];
      const e = esp[l["variante_id"]];
      const precio = l["precio_centavos"];
      const sin_lista = lista === null && e === undefined;
      if ((lista === null || precio !== lista) && precio !== e && !cambia && !(sin_lista && precio > 0 && !this.viejo))
        return ok({ code: "42501", message: "sin permiso para cambiar precio" }, 403);
      origenes[l["id"]] =
        precio === e ? "especial" : precio === lista ? "lista" : sin_lista && !cambia ? "sin_lista" : "manual";
      sub += l["cantidad"] * precio;
    }
    this.ticket += 1;
    const alerta = Object.values(origenes).includes("sin_lista");
    const datos = { ...(v["datos"] || {}), precio_sin_lista: alerta };
    this.poner("ventas", v["id"], {
      version: 1,
      datos,
      cliente_id: v["cliente_id"],
      ticket: this.ticket,
      estado: "activa",
      subtotal_centavos: sub,
      descuento_centavos: 0,
      cargos_centavos: v["cargos_centavos"] ?? 0,
      total_centavos: sub + (v["cargos_centavos"] ?? 0),
      pagado_centavos: 0,
      creada_en: "2026-11-26T15:00:00Z",
      creada_por: "vendedor",
      bajo_lista: false,
    });
    for (const l of v["lineas"]) {
      this.poner("lineas_venta", l["id"], {
        version: 1,
        datos: { ...(l["datos"] || {}), origen_precio: origenes[l["id"]] },
        venta_id: v["id"],
        variante_id: l["variante_id"],
        cantidad: l["cantidad"],
        precio_centavos: l["precio_centavos"],
        precio_lista_centavos: listas[l["variante_id"]],
      });
    }
    return ok({
      estado: "aplicada",
      venta_id: v["id"],
      version: 1,
      revision: this.rev,
      ticket: this.ticket,
      subtotal_centavos: sub,
      total_centavos: sub,
      pagado_centavos: 0,
      saldo_centavos: sub,
      bajo_lista: false,
      precio_especial_aplicado: Object.values(origenes).includes("especial"),
      cambio_manual_precio: Object.values(origenes).includes("manual"),
      precio_sin_lista: alerta,
      precios_lineas: v["lineas"].map((l: L.Json) => ({
        id: l["id"],
        origen: origenes[l["id"]],
        lista: listas[l["variante_id"]],
      })),
    });
  }
}

function servidor(): FalsoPrecio {
  const usuarios: Record<string, L.Usuario> = {};
  for (const [c, n] of [
    ["vende@x.com", "Vera Vende"],
    ["dueno@x.com", "Dora Dueña"],
  ])
    usuarios[c] = { clave: "clave1234", nombre: n };
  const mem = (pf: L.Json): L.Membresia[] => [
    { empresa_id: EMP, empresa: "Empresa Uno", rol: null, marca: { nombre: "Empresa Uno" }, perfil: pf },
  ];
  const f = new FalsoPrecio(usuarios, {});
  f.membresias = {
    "vende@x.com": mem(perfil("p-vende", "Vende", BASICO, "propias_dia")),
    "dueno@x.com": mem(perfil("p-dueno", "Dueño", DUENO, "todas")),
  };
  return f;
}

async function entrar(
  nav: Browser,
  falso: FalsoPrecio,
  url: string,
  correo: string,
  idioma: string
): Promise<{ ctx: BrowserContext; pg: Page; errores: string[] }> {
  const { ctx, pg, errores } = await L.nuevo(nav, falso, `window.LP_IDIOMA_INICIAL = '${idioma}';`);
  await L.entrar(pg, url, correo, "clave1234");
  await pg.waitForSelector("body.listo");
  // the Python interpolated C1 into the function source; a real function takes it as an argument
  await pg.waitForFunction((a) => !!LP.datos.variante(a.v) && !!LP.datos.cliente(a.c), { v: V_SIN, c: C1 });
  return { ctx, pg, errores };
}

async function elegir(pg: Page, texto: string): Promise<void> {
  await pg.locator("#pos-resultados button.renglon-var", { hasText: texto }).first().locator(".crece").click();
  await pg.waitForSelector("#sv-agregar");
}

async function correr(_nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const errores: string[] = [];
  for (const idioma of ["es", "en"]) {
    const T = TEXTOS[idioma];
    let falso = servidor();
    // ---------- 1) the seller (no venta:cambiar_precio) ----------
    {
      const { ctx, pg, errores: errs } = await entrar(nav, falso, url, "vende@x.com", idioma);
      assert.ok(!(await pg.evaluate(() => LP.permisos.puede("venta:cambiar_precio"))));
      await pg.evaluate((c) => {
        location.hash = "#/pos/nueva?cliente=" + c;
      }, C1);
      await pg.waitForSelector("#pos-resultados");
      // a priced presentation: the price is fixed, no warning
      await elegir(pg, "Con lista");
      assert.ok(
        (await pg.locator("#sv-precio[readonly]").count()) === 1 &&
          (await pg.locator("[data-aviso-sin-lista]").count()) === 0
      );
      await pg
        .locator(".modal .modal-pie button", { hasText: /Cancelar|Cancel/ })
        .first()
        .click();
      paso(`[${idioma}] A product with a list price: the price stays fixed and there is no alert`);
      // the unpriced presentation: editable price and the warning, nothing typed by default
      await elegir(pg, "Sin lista");
      assert.equal(await pg.locator("#sv-precio[readonly]").count(), 0, "price editable");
      assert.equal(await pg.inputValue("#sv-precio"), "", "no default price");
      assert.ok(
        (await pg.innerText(".modal [data-aviso-sin-lista]")).includes(T["linea"]),
        await pg.innerText(".modal")
      );
      await pg.click("#sv-agregar");
      await pg.waitForTimeout(300);
      assert.ok(
        (await pg.locator("#sv-agregar").count()) === 1 &&
          (await pg.locator("#pos-lineas .lt-fila[data-i]").count()) === 0,
        "cannot be added without a price"
      );
      await pg.fill("#sv-precio", "7.77");
      await pg.fill("#sv-cajas", "2");
      await pg.click("#sv-agregar");
      await pg.waitForSelector("#pos-lineas .lt-fila[data-i]");
      paso(
        `[${idioma}] No-list product: editable empty price field, the warning '${T["linea"].slice(0, 30)}…', cannot be added at 0/empty`
      );
      // on the line and before confirming
      let fila = pg.locator("#pos-lineas .lt-fila[data-i]").first();
      assert.equal(await fila.locator("[data-precio-fijo]").count(), 0);
      await fila.locator(".lt-abrir").click();
      await pg.waitForSelector("#le-guardar"); // the price is edited in the line editor now
      assert.ok(
        (await pg.locator("#le-precio").count()) === 1 && (await pg.locator("#le-precio[readonly]").count()) === 0,
        "price editable in the line editor"
      );
      await pg.keyboard.press("Escape");
      await pg.waitForSelector("#le-guardar", { state: "detached" });
      assert.ok(
        (await fila.innerText()).includes(T["insignia"]) &&
          (await fila.locator("[data-sin-lista]").innerText()).includes(T["linea"])
      );
      assert.ok(
        (await pg.innerText("#pos-aviso-sinlista")).includes(T["caja"]) &&
          (await pg.innerText("#pos-aviso-sinlista")).includes("Sin lista")
      );
      assert.ok(
        ["$15.54", "15,54 $", "$15.54"].includes(await pg.locator("#t-total").innerText()),
        await pg.locator("#t-total").innerText()
      );
      paso(
        `[${idioma}] The line shows the badge '${T["insignia"]}' and the warning; the box before the confirm button names the product; total = price x quantity`
      );
      // the editor refuses 0 and an emptied price (the line keeps its price)
      await fila.locator(".lt-abrir").click();
      await pg.waitForSelector("#le-guardar");
      for (const valor of ["0", ""]) {
        await pg.fill("#le-precio", valor);
        await pg.click("#le-guardar");
        await pg.waitForTimeout(200);
        assert.equal(await pg.locator("#le-guardar").count(), 1, "the editor stays open without a price");
      }
      await pg.keyboard.press("Escape");
      await pg.waitForSelector("#le-guardar", { state: "detached" });
      assert.equal(await pg.evaluate(() => LP.datos.meta("borradorPOS").lineas[0].precio), 777);
      // confirm blocked at 0: the special price of another customer falls back to 0 when the customer changes back (no list price)
      for (const nombreCliente of ["Tienda Dos", "Tienda Uno"]) {
        await pg.click("#pos-btn-cliente");
        await pg.fill("#bc-q", nombreCliente);
        await pg.waitForTimeout(250);
        await pg.locator(".modal [data-id]").first().click();
        await pg.waitForSelector(".modal", { state: "detached" });
      }
      assert.equal(await pg.evaluate(() => LP.datos.meta("borradorPOS").lineas[0].precio), 0);
      await pg.click("#pos-cobrar");
      await pg.waitForSelector(".modal");
      assert.ok((await pg.innerText(".modal")).includes(T["falta"]), await pg.innerText(".modal"));
      await pg.locator(".modal .modal-pie button").last().click();
      await pg.waitForSelector(".modal", { state: "detached" });
      assert.equal(
        await pg.evaluate(() => LP.datos.ventas().filter((v: any) => v.tipo === "venta" && !v.demo).length),
        0
      );
      paso(
        `[${idioma}] Confirm is blocked with 'Missing price' while the price is 0; the editor refuses 0 and empty; nothing is saved`
      );
      // a priced line stays fixed; another customer with a special price on the unpriced product: fixed as well
      await editarLinea(pg, 0, { precio: "7.77" });
      await elegirMetodo(pg, "Efectivo");
      // confirm (offline first: the sale is queued, the alert is already there); the receipt preview opens by itself
      falso.sin_red = true;
      await pg.click("#pos-cobrar");
      await pg.waitForSelector(".modal .recibo, .modal .r");
      await pg.waitForTimeout(300);
      const texto = await pg.innerText(".modal");
      assert.ok(texto.includes("INV-"), texto.slice(0, 200));
      for (const prohibido of ["lerta de precio", "rice alert", "sin precio de lista", "no list price", "sin_lista"]) {
        assert.ok(!texto.includes(prohibido), JSON.stringify([prohibido, texto.slice(0, 300)]));
      }
      await pg.locator(".modal .modal-pie button", { hasText: /^(Cerrar|Close)$/ }).click();
      await pg.waitForSelector(".modal", { state: "detached" });
      paso(`[${idioma}] The receipt carries no price alert (customers must not see it)`);
      await pg.waitForSelector("[data-a=recibo]");
      const vid: string = await pg.evaluate(() => LP.datos.ventas().filter((v: any) => v.tipo === "venta")[0].id);
      const local = await pg.evaluate((id) => {
        const v = LP.datos.venta(id);
        return {
          alerta: v.precioSinLista,
          origen: v.lineas[0].origenPrecio,
          total: v.total,
          prov: !!v.ticketProvisional,
        };
      }, vid);
      assert.deepEqual(local, { alerta: true, origen: "sin_lista", total: 1554, prov: true });
      assert.ok(
        (await pg.locator("[data-alerta-precio]").count()) >= 2,
        "the seller sees the alert on their own sale too (banner and line)"
      );
      paso(`[${idioma}] Offline: the sale is queued with the alert already set (origin sin_lista, total 15.54)`);
      const avisoProvisional = pg.locator(".aviso-caja.aviso", { hasText: /^(Provisional ticket|Ticket provisional)/ });
      assert.equal(await avisoProvisional.count(), 1, "offline: the sale shows the provisional-ticket notice");
      // the final number arrives while the receipt preview is open (tester, Dec 18): the screen must catch up once it closes
      await pg.click("[data-a=recibo]");
      await pg.waitForSelector(".modal .recibo, .modal .r");
      falso.sin_red = false;
      await pg.evaluate(() => LP.syncEntidad.sincronizar());
      await pg.waitForFunction((id) => {
        const v = LP.datos.venta(id);
        return v && !v.ticketProvisional;
      }, vid);
      await pg.locator(".modal .modal-pie button", { hasText: /^(Cerrar|Close)$/ }).click();
      await pg.waitForSelector(".modal", { state: "detached" });
      await expect(avisoProvisional).toHaveCount(0);
      paso(
        `[${idioma}] Back online: closing the receipt drops the provisional notice (no reload, no leaving the sale)`
      );
      const enviada = falso.llamadas.filter((c) => c[1].endsWith("routero_venta_confirmar")).at(-1)![2]["p_venta"];
      assert.ok(
        enviada["lineas"][0]["precio_centavos"] === 777 && !JSON.stringify(enviada).includes("origen_precio"),
        JSON.stringify(enviada)
      );
      const despues = await pg.evaluate((id) => {
        const v = LP.datos.venta(id);
        return {
          alerta: v.precioSinLista,
          origen: v.lineas[0].origenPrecio,
          ticket: v.ticket,
          ops: LP.datos.cola().ops.length,
        };
      }, vid);
      assert.deepEqual(despues, { alerta: true, origen: "sin_lista", ticket: 1, ops: 0 });
      paso(
        `[${idioma}] After the server answers: the same alert and origin as the server recorded; the queue is empty`
      );
      // special price of the customer on the unpriced product: fixed, no alert
      await pg.evaluate((c) => {
        location.hash = "#/pos/nueva?cliente=" + c;
      }, C2);
      await pg.waitForSelector("#pos-resultados");
      await pg.waitForFunction(
        () =>
          LP.datos.cliente("c0000000-0000-4000-8000-000000000002") &&
          LP.datos.precioPara("c0000000-0000-4000-8000-000000000002", "d0000000-0000-4000-8000-000000000003").especial
      );
      await elegir(pg, "Sin lista");
      assert.ok(
        (await pg.locator("#sv-precio[readonly]").count()) === 1 &&
          (await pg.inputValue("#sv-precio")) === "5.00" &&
          (await pg.locator("[data-aviso-sin-lista]").count()) === 0
      );
      await pg.click("#sv-agregar");
      await pg.waitForSelector("#pos-lineas .lt-fila[data-i]");
      assert.ok(
        (await pg.locator("#pos-lineas [data-precio-fijo]").count()) === 1 &&
          (await pg.locator("#pos-aviso-sinlista [data-aviso-sin-lista]").count()) === 0
      );
      assert.ok(!(await pg.innerText("#pos-lineas")).includes(T["insignia"]));
      paso(`[${idioma}] A customer's special price on the unpriced product applies as is: fixed price, no alert`);
      errores.push(...errs);
      await ctx.close();
    }

    // ---------- 2) the owner reviews ----------
    {
      const { ctx, pg, errores: errs } = await entrar(nav, falso, url, "dueno@x.com", idioma);
      await pg.waitForFunction(() => LP.datos.ventas().some((v: any) => v.tipo === "venta"));
      await pg.evaluate(() => {
        location.hash = "#/ventas";
      });
      await pg.waitForSelector("#v-tabla tr.clic");
      const fila = pg.locator("#v-tabla tr.clic").first();
      assert.ok(
        (await fila.innerText()).includes(T["insignia"]) && (await fila.locator("[data-alerta-precio]").count()) >= 1
      );
      await pg.selectOption('[data-f="precio"]', "alerta");
      await pg.waitForSelector("#v-tabla tr.clic");
      assert.equal(await pg.locator("#v-tabla tr.clic").count(), 1);
      paso(
        `[${idioma}] Owner: the sales list row shows the badge '${T["insignia"]}' and the price filter has the alert option`
      );
      await fila.click();
      await pg.waitForSelector("[data-a=recibo]");
      assert.ok((await pg.locator(".aviso-caja[data-alerta-precio]").innerText()).includes(T["detalle"]));
      const linea = pg.locator("table.tabla tbody tr", { hasText: "Sin lista" }).first();
      assert.ok((await linea.innerText()).includes(T["insignia"]));
      paso(`[${idioma}] Owner: the sale detail has the banner '${T["detalle"].slice(0, 30)}…' and the marked line`);
      errores.push(...errs);
      await ctx.close();
    }

    // ---------- 3) the server BEFORE the migration ----------
    {
      falso = servidor();
      falso.viejo = true;
      const { ctx, pg, errores: errs } = await entrar(nav, falso, url, "vende@x.com", idioma);
      await pg.evaluate((c) => {
        location.hash = "#/pos/nueva?cliente=" + c;
      }, C1);
      await pg.waitForSelector("#pos-resultados");
      await elegir(pg, "Sin lista");
      await pg.fill("#sv-precio", "7.77");
      await pg.click("#sv-agregar");
      await pg.waitForSelector("#pos-lineas .lt-fila[data-i]");
      await elegirMetodo(pg, "Efectivo");
      await pg.click("#pos-cobrar");
      await pg.waitForSelector("[data-a=recibo]");
      const vid: string = await pg.evaluate(() => LP.datos.ventas().filter((v: any) => v.tipo === "venta")[0].id);
      await pg.evaluate(() => LP.syncEntidad.sincronizar());
      await pg.waitForFunction(() => LP.datos.cola().ops.some((o: any) => o.estado === "rechazada"));
      const op = await pg.evaluate(() => {
        const o = LP.datos.cola().ops[0];
        return { estado: o.estado, error: o.error, n: LP.datos.cola().ops.length };
      });
      assert.deepEqual(op, { estado: "rechazada", error: T["rechazo"], n: 1 });
      await pg.waitForFunction(
        () =>
          document.getElementById("toasts") &&
          (document.getElementById("toasts") as HTMLElement).textContent!.includes("sin permiso para cambiar precio")
      );
      assert.ok(
        await pg.evaluate((id) => {
          const v = LP.datos.venta(id);
          return !!v && v.total === 777 && v.lineas.length === 1;
        }, vid),
        "the sale stays on the device"
      );
      paso(
        `[${idioma}] Server before the migration: 42501 → the sale is rejected with the usual message ('${T["rechazo"]}') and stays on the device`
      );
      errores.push(...errs);
      await ctx.close();
    }
    assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
  }
  assert.ok(!errores.length, `Console errors: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 requests to other servers and 0 console errors");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cuales = args.length ? args : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  for (const c of cuales) {
    console.log(`\n== precio sin lista: ${rutas[c]} ==`);
    try {
      await correr(c, "file://" + rutas[c], nav);
      console.log("  OK");
    } catch (e) {
      fallas += 1;
      console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
      console.log(e instanceof Error ? e.stack : "");
    }
  }
  await nav.close();
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
