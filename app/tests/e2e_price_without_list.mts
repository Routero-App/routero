/*
  tests/e2e_price_without_list.mts — Price alert for a presentation WITHOUT list price (Playwright + Chrome).
  Like e2e_login.mts: EVERY call to Supabase is answered by a fake server; nothing leaves the machine.
  Usage: node tests/e2e_price_without_list.mts [index|dist]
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
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";
import { chooseMethod, editLine } from "./pos_help.mts";

declare const LP: any; // page global of the app

const ROOT = L.APP_ROOT;
const COMPANY = "e0000000-0000-4000-8000-000000000001";
const P1 = "b0000000-0000-4000-8000-000000000001";
export const V_LIST = "d0000000-0000-4000-8000-000000000001"; // has a list price
const V_WITHOUT = "d0000000-0000-4000-8000-000000000003"; // has NO list price
export const C1 = "c0000000-0000-4000-8000-000000000001"; // no special prices
const C2 = "c0000000-0000-4000-8000-000000000002"; // special price on V_WITHOUT
const BASIC = ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "venta:crear", "cobro:registrar"];
const OWNER = [...BASIC, "venta:cambiar_precio", "venta:anular", "clientes:editar", "catalogo:editar", "ventas:todas"];

const TEXTS: Record<string, Record<string, string>> = {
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

function profile(pid: string, name: string, permissions: string[], scope: string): L.Json {
  return {
    id: pid,
    version: 1,
    nombre: name,
    color: "#336699",
    permisos: permissions,
    alcance_ventas: scope,
    pantalla_inicial: "inicio",
    plantilla: null,
    en_uso: 1,
  };
}

/** The fake server with a catalogue (one priced and one unpriced presentation), two customers, and the price rule of the migration. */
export class FakePriceServer extends L.FakeServer {
  rev = 0;
  filas: L.Json[] = [];
  ticket = 0;
  viejo = false;
  sin_red = false;

  constructor(users: Record<string, L.User>, memberships: Record<string, L.Membership[]>) {
    super(users, memberships);
    this.poner("productos", P1, {
      version: 1,
      datos: { nombre: "Producto de prueba", activo: true, categoria: "General" },
    });
    this.poner("variantes", V_LIST, {
      version: 1,
      producto_id: P1,
      precio_centavos: 1000,
      activo: true,
      datos: { tamano: "Con lista", sabor: "", unidades: 1 },
    });
    this.poner("variantes", V_WITHOUT, {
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
        precios_especiales: { [V_WITHOUT]: 500 },
      },
    });
  }

  poner(entity: string, id: string, row: L.Json): void {
    this.rev += 1;
    this.filas.push({ entidad: entity, id, revision: this.rev, baja: false, fila: { ...row, id, revision: this.rev } });
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const routePath = req
      .url()
      .replace(/^https:\/\/[^/]+/, "")
      .split("?")[0];
    const fn = routePath.split("/").at(-1) as string;
    if (this.sin_red && req.method() !== "OPTIONS" && routePath.startsWith("/rest/v1/rpc/"))
      return route.abort("internetdisconnected");
    if (
      req.method() !== "OPTIONS" &&
      routePath.startsWith("/rest/v1/rpc/") &&
      (fn === "routero_cambios_desde" ||
        fn === "routero_sync_compacto" ||
        fn === "routero_filas" ||
        fn === "routero_venta_confirmar")
    ) {
      const h: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers())) h[k.toLowerCase()] = v;
      let body: L.Json = {};
      try {
        body = JSON.parse(req.postData() || "{}");
      } catch {
        /* body is not JSON: treated as empty */
      }
      this.llamadas.push([req.method(), routePath, body, req.url()]);
      const email = this.correo_de(h) as string;
      const ok = (d: L.Json, st = 200) =>
        route.fulfill({
          status: st,
          headers: { ...L.CORS, "content-type": "application/json" },
          body: JSON.stringify(d),
        });
      if (fn === "routero_cambios_desde") {
        const changes = this.filas.filter((f) => f["revision"] > body["p_revision"]);
        return ok({ estado: "ok", revision: this.rev, hay_mas: false, cambios: changes });
      }
      if (fn === "routero_filas") {
        const ids = (body["p_ids"] ?? []) as string[];
        const changes = this.filas.filter((f) => f["entidad"] === body["p_entidad"] && ids.includes(f["id"]));
        return ok({ estado: "ok", revision: this.rev, hay_mas: false, cambios: changes });
      }
      if (fn === "routero_sync_compacto") {
        // first sync in one page: every stored row (no sales in this fake), the snapshot revision, no next page
        return ok({
          estado: "ok",
          tope: this.rev,
          corte: new Date().toISOString(),
          cambios: body["p_modo"] === "inicial" ? this.filas : [],
          siguiente: null,
        });
      }
      return this.confirmar_venta(body["p_venta"], email, ok);
    }
    return super.manejar(route, req);
  }

  /** The rule of 20261126000200 (this.viejo = the server before that migration). */
  confirmar_venta(v: L.Json, email: string, ok: (d: L.Json, st?: number) => Promise<void>): Promise<void> {
    const changes = this.membresias[email][0]["perfil"]["permisos"].includes("venta:cambiar_precio");
    const spec: Record<string, number> = Object.fromEntries(
      this.filas
        .filter((f) => f["entidad"] === "clientes")
        .map((f) => [f["id"], f["fila"]["datos"]["precios_especiales"] ?? {}])
    )[v["cliente_id"]];
    const lists: Record<string, number | null> = Object.fromEntries(
      this.filas.filter((f) => f["entidad"] === "variantes").map((f) => [f["id"], f["fila"]["precio_centavos"]])
    );
    const origins: Record<string, string> = {};
    let sub = 0;
    for (const l of v["lineas"]) {
      const list = lists[l["variante_id"]];
      const e = spec[l["variante_id"]];
      const price = l["precio_centavos"];
      const without_list = list === null && e === undefined;
      if ((list === null || price !== list) && price !== e && !changes && !(without_list && price > 0 && !this.viejo))
        return ok({ code: "42501", message: "sin permiso para cambiar precio" }, 403);
      origins[l["id"]] =
        price === e ? "especial" : price === list ? "lista" : without_list && !changes ? "sin_lista" : "manual";
      sub += l["cantidad"] * price;
    }
    this.ticket += 1;
    const alert = Object.values(origins).includes("sin_lista");
    const data = { ...(v["datos"] || {}), precio_sin_lista: alert };
    this.poner("ventas", v["id"], {
      version: 1,
      datos: data,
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
        datos: { ...(l["datos"] || {}), origen_precio: origins[l["id"]] },
        venta_id: v["id"],
        variante_id: l["variante_id"],
        cantidad: l["cantidad"],
        precio_centavos: l["precio_centavos"],
        precio_lista_centavos: lists[l["variante_id"]],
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
      precio_especial_aplicado: Object.values(origins).includes("especial"),
      cambio_manual_precio: Object.values(origins).includes("manual"),
      precio_sin_lista: alert,
      precios_lineas: v["lineas"].map((l: L.Json) => ({
        id: l["id"],
        origen: origins[l["id"]],
        lista: lists[l["variante_id"]],
      })),
    });
  }
}

export function server(): FakePriceServer {
  const users: Record<string, L.User> = {};
  for (const [c, n] of [
    ["vende@x.com", "Vera Vende"],
    ["dueno@x.com", "Dora Dueña"],
  ])
    users[c] = { clave: "clave1234", nombre: n };
  const mem = (pf: L.Json): L.Membership[] => [
    { empresa_id: COMPANY, empresa: "Empresa Uno", rol: null, marca: { nombre: "Empresa Uno" }, perfil: pf },
  ];
  const f = new FakePriceServer(users, {});
  f.membresias = {
    "vende@x.com": mem(profile("p-vende", "Vende", BASIC, "propias_dia")),
    "dueno@x.com": mem(profile("p-dueno", "Dueño", OWNER, "todas")),
  };
  return f;
}

export async function enter(
  nav: Browser,
  fake: FakePriceServer,
  url: string,
  email: string,
  language: string
): Promise<{ ctx: BrowserContext; pg: Page; errores: string[] }> {
  const { ctx, pg, errores: errors } = await L.newSession(nav, fake, `window.LP_IDIOMA_INICIAL = '${language}';`);
  await L.signIn(pg, url, email, "clave1234");
  await pg.waitForSelector("body.listo");
  // the Python interpolated C1 into the function source; a real function takes it as an argument
  await pg.waitForFunction((a) => !!LP.datos.variante(a.v) && !!LP.datos.cliente(a.c), { v: V_WITHOUT, c: C1 });
  return { ctx, pg, errores: errors };
}

export async function choose(pg: Page, text: string): Promise<void> {
  await pg.locator("#pos-resultados button.renglon-var", { hasText: text }).first().locator(".crece").click();
  await pg.waitForSelector("#sv-agregar");
}

async function run(_name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const errors: string[] = [];
  for (const language of ["es", "en"]) {
    const T = TEXTS[language];
    let fake = server();
    // ---------- 1) the seller (no venta:cambiar_precio) ----------
    {
      const { ctx, pg, errores: errs } = await enter(nav, fake, url, "vende@x.com", language);
      assert.ok(!(await pg.evaluate(() => LP.permisos.puede("venta:cambiar_precio"))));
      await pg.evaluate((c) => {
        location.hash = "#/pos/nueva?cliente=" + c;
      }, C1);
      await pg.waitForSelector("#pos-resultados");
      // a priced presentation: the price is fixed, no warning
      await choose(pg, "Con lista");
      assert.ok(
        (await pg.locator("#sv-precio[readonly]").count()) === 1 &&
          (await pg.locator("[data-aviso-sin-lista]").count()) === 0
      );
      await pg
        .locator(".modal .modal-pie button", { hasText: /Cancelar|Cancel/ })
        .first()
        .click();
      step(`[${language}] A product with a list price: the price stays fixed and there is no alert`);
      // the unpriced presentation: editable price and the warning, nothing typed by default
      await choose(pg, "Sin lista");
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
      step(
        `[${language}] No-list product: editable empty price field, the warning '${T["linea"].slice(0, 30)}…', cannot be added at 0/empty`
      );
      // on the line and before confirming
      let row = pg.locator("#pos-lineas .lt-fila[data-i]").first();
      assert.equal(await row.locator("[data-precio-fijo]").count(), 0);
      await row.locator(".lt-abrir").click();
      await pg.waitForSelector("#le-guardar"); // the price is edited in the line editor now
      assert.ok(
        (await pg.locator("#le-precio").count()) === 1 && (await pg.locator("#le-precio[readonly]").count()) === 0,
        "price editable in the line editor"
      );
      await pg.keyboard.press("Escape");
      await pg.waitForSelector("#le-guardar", { state: "detached" });
      assert.ok(
        (await row.innerText()).includes(T["insignia"]) &&
          (await row.locator("[data-sin-lista]").innerText()).includes(T["linea"])
      );
      assert.ok(
        (await pg.innerText("#pos-aviso-sinlista")).includes(T["caja"]) &&
          (await pg.innerText("#pos-aviso-sinlista")).includes("Sin lista")
      );
      assert.ok(
        ["$15.54", "15,54 $", "$15.54"].includes(await pg.locator("#t-total").innerText()),
        await pg.locator("#t-total").innerText()
      );
      step(
        `[${language}] The line shows the badge '${T["insignia"]}' and the warning; the box before the confirm button names the product; total = price x quantity`
      );
      // the editor refuses 0 and an emptied price (the line keeps its price)
      await row.locator(".lt-abrir").click();
      await pg.waitForSelector("#le-guardar");
      for (const value of ["0", ""]) {
        await pg.fill("#le-precio", value);
        await pg.click("#le-guardar");
        await pg.waitForTimeout(200);
        assert.equal(await pg.locator("#le-guardar").count(), 1, "the editor stays open without a price");
      }
      await pg.keyboard.press("Escape");
      await pg.waitForSelector("#le-guardar", { state: "detached" });
      assert.equal(await pg.evaluate(() => LP.datos.meta("borradorPOS").lineas[0].precio), 777);
      // confirm blocked at 0: the special price of another customer falls back to 0 when the customer changes back (no list price)
      for (const customerName of ["Tienda Dos", "Tienda Uno"]) {
        await pg.click("#pos-btn-cliente");
        await pg.fill("#bc-q", customerName);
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
      step(
        `[${language}] Confirm is blocked with 'Missing price' while the price is 0; the editor refuses 0 and empty; nothing is saved`
      );
      // a priced line stays fixed; another customer with a special price on the unpriced product: fixed as well
      await editLine(pg, 0, { precio: "7.77" });
      await chooseMethod(pg, "Efectivo");
      // confirm (offline first: the sale is queued, the alert is already there); the receipt preview opens by itself
      fake.sin_red = true;
      await pg.click("#pos-cobrar");
      await pg.waitForSelector(".modal .recibo, .modal .r");
      await pg.waitForTimeout(300);
      const text = await pg.innerText(".modal");
      assert.ok(text.includes("INV-"), text.slice(0, 200));
      for (const forbidden of ["lerta de precio", "rice alert", "sin precio de lista", "no list price", "sin_lista"]) {
        assert.ok(!text.includes(forbidden), JSON.stringify([forbidden, text.slice(0, 300)]));
      }
      await pg.locator(".modal .modal-pie button", { hasText: /^(Cerrar|Close)$/ }).click();
      await pg.waitForSelector(".modal", { state: "detached" });
      step(`[${language}] The receipt carries no price alert (customers must not see it)`);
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
      step(`[${language}] Offline: the sale is queued with the alert already set (origin sin_lista, total 15.54)`);
      const provisionalNotice = pg.locator(".aviso-caja.aviso", {
        hasText: /^(Provisional ticket|Ticket provisional)/,
      });
      assert.equal(await provisionalNotice.count(), 1, "offline: the sale shows the provisional-ticket notice");
      // the final number arrives while the receipt preview is open (tester, Dec 18): the screen must catch up once it closes
      await pg.click("[data-a=recibo]");
      await pg.waitForSelector(".modal .recibo, .modal .r");
      fake.sin_red = false;
      await pg.evaluate(() => LP.syncEntidad.sincronizar());
      await pg.waitForFunction((id) => {
        const v = LP.datos.venta(id);
        return v && !v.ticketProvisional;
      }, vid);
      await pg.locator(".modal .modal-pie button", { hasText: /^(Cerrar|Close)$/ }).click();
      await pg.waitForSelector(".modal", { state: "detached" });
      await expect(provisionalNotice).toHaveCount(0);
      step(
        `[${language}] Back online: closing the receipt drops the provisional notice (no reload, no leaving the sale)`
      );
      const sent = fake.llamadas.filter((c) => c[1].endsWith("routero_venta_confirmar")).at(-1)![2]["p_venta"];
      assert.ok(
        sent["lineas"][0]["precio_centavos"] === 777 && !JSON.stringify(sent).includes("origen_precio"),
        JSON.stringify(sent)
      );
      const after = await pg.evaluate((id) => {
        const v = LP.datos.venta(id);
        return {
          alerta: v.precioSinLista,
          origen: v.lineas[0].origenPrecio,
          ticket: v.ticket,
          ops: LP.datos.cola().ops.length,
        };
      }, vid);
      assert.deepEqual(after, { alerta: true, origen: "sin_lista", ticket: 1, ops: 0 });
      step(
        `[${language}] After the server answers: the same alert and origin as the server recorded; the queue is empty`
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
      await choose(pg, "Sin lista");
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
      step(`[${language}] A customer's special price on the unpriced product applies as is: fixed price, no alert`);
      errors.push(...errs);
      await ctx.close();
    }

    // ---------- 2) the owner reviews ----------
    {
      const { ctx, pg, errores: errs } = await enter(nav, fake, url, "dueno@x.com", language);
      await pg.waitForFunction(() => LP.datos.ventas().some((v: any) => v.tipo === "venta"));
      await pg.evaluate(() => {
        location.hash = "#/ventas";
      });
      await pg.waitForSelector("#v-tabla tr.clic");
      const row = pg.locator("#v-tabla tr.clic").first();
      assert.ok(
        (await row.innerText()).includes(T["insignia"]) && (await row.locator("[data-alerta-precio]").count()) >= 1
      );
      await pg.selectOption('[data-f="precio"]', "alerta");
      await pg.waitForSelector("#v-tabla tr.clic");
      assert.equal(await pg.locator("#v-tabla tr.clic").count(), 1);
      step(
        `[${language}] Owner: the sales list row shows the badge '${T["insignia"]}' and the price filter has the alert option`
      );
      await row.click();
      await pg.waitForSelector("[data-a=recibo]");
      assert.ok((await pg.locator(".aviso-caja[data-alerta-precio]").innerText()).includes(T["detalle"]));
      const line = pg.locator("table.tabla tbody tr", { hasText: "Sin lista" }).first();
      assert.ok((await line.innerText()).includes(T["insignia"]));
      step(`[${language}] Owner: the sale detail has the banner '${T["detalle"].slice(0, 30)}…' and the marked line`);
      errors.push(...errs);
      await ctx.close();
    }

    // ---------- 3) the server BEFORE the migration ----------
    {
      fake = server();
      fake.viejo = true;
      const { ctx, pg, errores: errs } = await enter(nav, fake, url, "vende@x.com", language);
      await pg.evaluate((c) => {
        location.hash = "#/pos/nueva?cliente=" + c;
      }, C1);
      await pg.waitForSelector("#pos-resultados");
      await choose(pg, "Sin lista");
      await pg.fill("#sv-precio", "7.77");
      await pg.click("#sv-agregar");
      await pg.waitForSelector("#pos-lineas .lt-fila[data-i]");
      await chooseMethod(pg, "Efectivo");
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
      step(
        `[${language}] Server before the migration: 42501 → the sale is rejected with the usual message ('${T["rechazo"]}') and stays on the device`
      );
      errors.push(...errs);
      await ctx.close();
    }
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas.slice(0, 5)));
  }
  assert.ok(!errors.length, `Console errors: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 requests to other servers and 0 console errors");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const which = args.length ? args : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  for (const c of which) {
    console.log(`
== price without list: ${routes[c]} ==`);
    try {
      await run(c, "file://" + routes[c], nav);
      console.log("  OK");
    } catch (e) {
      failures += 1;
      console.log(`  FAIL: ${e instanceof Error ? e.message : e}`);
      console.log(e instanceof Error ? e.stack : "");
    }
  }
  await nav.close();
  console.log("\n" + (!failures ? "ALL GREEN" : `${failures} with failures`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
