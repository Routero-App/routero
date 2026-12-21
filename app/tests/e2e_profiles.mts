/*
  tests/e2e_profiles.mts — Editable profiles and buttons by permission (Playwright + Chrome).
  Like e2e_login: ALL calls to Supabase are intercepted with a fake server; nothing goes out to the internet.
  Usage: node tests/e2e_profiles.mts [index|dist]
  Cases:
   - Settings → Team → Profiles: list, new profile (grouped matrix, scope, initial screen), duplicate, edit/rename,
     delete (disabled if in use) and invite choosing a profile
   - Buttons the profile does not allow do NOT appear: Void, change price and discount, create/edit customer, register payment
   - The profile comes from the server (not from the role): two people with the same decorative role and different profiles see different things
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page, type Request, type Route } from "playwright";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { APP_ROOT: ROOT } = L;
const ALL = [
  "ver:inicio",
  "ver:pos",
  "ver:ventas",
  "ver:clientes",
  "ver:catalogo",
  "ver:inventario",
  "ver:entregas",
  "ver:pagos",
  "ver:config",
  "clientes:editar",
  "catalogo:editar",
  "costos:ver",
  "venta:crear",
  "venta:cambiar_precio",
  "venta:anular",
  "cobro:registrar",
  "ruta:editar",
  "inventario:registrar",
  "camiones:editar",
  "config:empresa",
  "config:impresora",
  "config:numeracion",
  "config:impuestos",
  "config:inventario",
  "config:vendedores",
  "config:zonas",
  "config:camiones",
  "config:precio",
  "config:acerca",
  "config:importar",
  "config:respaldo",
  "config:demo",
  "equipo:gestionar",
  "perfiles:editar",
];
const BASIC = ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "venta:crear"];

function profile(pid: string, name: string, permissions: string[], scope = "todas", home = "inicio"): L.Json {
  return {
    id: pid,
    version: 1,
    nombre: name,
    color: "#336699",
    permisos: permissions,
    alcance_ventas: scope,
    pantalla_inicial: home,
    plantilla: null,
    en_uso: 0,
  };
}

/** Adds the company's profiles and their RPC functions. */
class FakeProfiles extends L.FakeServer {
  perfiles: L.Json[];

  constructor(users: Record<string, L.User>, memberships: Record<string, L.Membership[]>) {
    super(users, memberships);
    this.perfiles = [
      profile("p-dueno", "Dueño", ALL),
      profile("p-total", "Vende con todo", [
        ...BASIC,
        "venta:cambiar_precio",
        "venta:anular",
        "clientes:editar",
        "cobro:registrar",
      ]),
      profile("p-basico", "Vende sin extras", BASIC),
    ];
    this.perfiles[0]["en_uso"] = 1;
    this.perfiles[1]["en_uso"] = 1;
    this.perfiles[2]["en_uso"] = 1;
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const routePath = req
      .url()
      .replace(/^https:\/\/[^/]+/, "")
      .split("?")[0];
    const fn = routePath.split("/").at(-1) as string;
    if (
      routePath.startsWith("/rest/v1/rpc/") &&
      ["routero_perfiles", "routero_perfil_guardar", "routero_perfil_eliminar", "routero_asignar_perfil"].includes(fn)
    ) {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
      let body: L.Json = {};
      try {
        body = JSON.parse(req.postData() || "{}");
      } catch {
        /* body is not JSON: treated as empty */
      }
      this.llamadas.push([req.method(), routePath, body, req.url()]);
      const ok = (d: L.Json, st = 200) =>
        route.fulfill({
          status: st,
          headers: { ...L.CORS, "content-type": "application/json" },
          body: JSON.stringify(d),
        });
      if (fn === "routero_perfiles") return ok(this.perfiles);
      if (fn === "routero_perfil_guardar") {
        let p = body["p_perfil"];
        if (this.perfiles.some((x) => x["nombre"].toLowerCase() === p["nombre"].toLowerCase() && x["id"] !== p["id"])) {
          return ok({ code: "22023", message: "ya hay un perfil con ese nombre" }, 400);
        }
        if (p["id"]) {
          for (const x of this.perfiles) {
            if (x["id"] === p["id"]) {
              for (const k of ["nombre", "color", "permisos", "alcance_ventas", "pantalla_inicial"]) x[k] = p[k];
              x["version"] += 1;
            }
          }
        } else {
          this.perfiles.push(
            profile(
              `p-${this.perfiles.length + 1}`,
              p["nombre"],
              p["permisos"],
              p["alcance_ventas"],
              p["pantalla_inicial"]
            )
          );
          p = this.perfiles.at(-1);
        }
        return ok({ estado: "aplicada", perfil_id: p["id"] ?? null, version: 2, revision: 1 });
      }
      if (fn === "routero_perfil_eliminar") {
        const x = this.perfiles.filter((y) => y["id"] === body["p_perfil"])[0];
        if (x["en_uso"]) return ok({ code: "22023", message: "perfil en uso" }, 400);
        this.perfiles.splice(this.perfiles.indexOf(x), 1);
        return ok({ estado: "aplicada" });
      }
      return ok({ estado: "aplicada" });
    }
    return super.manejar(route, req);
  }
}

function calls(fake: L.FakeServer, fn: string): L.Call[] {
  return fake.llamadas.filter((c) => c[1].endsWith(fn));
}

async function run(_name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const mem = (pf: L.Json): L.Membership => ({
    empresa_id: "e-1",
    empresa: "Empresa Uno",
    rol: null,
    marca: { nombre: "Empresa Uno" },
    perfil: pf,
  });
  const users = Object.fromEntries(
    [
      ["dueno@x.com", "Dora Dueña"],
      ["total@x.com", "Tito Total"],
      ["basico@x.com", "Beto Básico"],
    ].map(([c, nm]) => [c, { clave: "clave1234", nombre: nm }])
  );
  const fake = new FakeProfiles(users, {});
  const p_srv = (pid: string) => fake.perfiles.filter((p) => p["id"] === pid)[0];
  fake.membresias = {
    "dueno@x.com": [mem(p_srv("p-dueno"))],
    "total@x.com": [mem(p_srv("p-total"))],
    "basico@x.com": [mem(p_srv("p-basico"))],
  };
  const errors: string[] = [];

  // ---------- 1) The owner's profiles screen ----------
  {
    const { ctx, pg, errores: errs } = await L.newSession(nav, fake);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/config/equipo";
    });
    await pg.waitForSelector("#pf-lista .fila-lista");
    const names = await pg.$$eval("#pf-lista .nombre-fila", (els) => els.map((e) => e.textContent));
    assert.deepEqual(names, ["Dueño", "Vende con todo", "Vende sin extras"], JSON.stringify(names));
    assert.equal(
      await pg.locator('#pf-lista [data-a="eliminar"][disabled]').count(),
      3,
      "profiles in use can't be deleted"
    );
    step("Team → Profiles: lists the company's profiles; those in use can't be deleted");
    // new profile
    await pg.click("#pf-nuevo");
    await pg.waitForSelector("#pf-matriz");
    const groups = await pg.$$eval("#pf-matriz legend", (els) => els.map((e) => e.textContent));
    assert.deepEqual(
      groups,
      ["Pantallas", "Clientes", "Catálogo", "Ventas", "Cobros", "Entregas", "Inventario", "Configuración", "Equipo"],
      JSON.stringify(groups)
    );
    const total: number = await pg.evaluate(() => LP.permisos.visibleCatalog().length);
    // 35 in the catalog (the SAME as the server's; ver:pedidos-hoja and config:borrar were retired)
    assert.equal(await pg.evaluate(() => LP.permisos.CATALOGO.length), 35);
    assert.equal(await pg.locator('#pf-matriz input[value="ver:pedidos-hoja"]').count(), 0);
    assert.equal(await pg.locator('#pf-matriz input[value="config:borrar"]').count(), 0);
    const checkboxes = await pg.locator("#pf-matriz input[type=checkbox]").count();
    assert.ok(checkboxes === total && total === 35);
    step(`Nuevo perfil: matriz de ${total} permisos agrupada (${groups.slice(0, 3).join(", ")}…)`);
    const note = await pg.innerText("#pf-nota-editar");
    assert.ok(note.includes("subconjunto") && note.includes("dueño"), note);
    assert.equal(await pg.locator("#pf-nota-editar").count(), 1);
    step(
      "S-14: the perfiles:editar permission carries a note (only permissions one already has are given; only the owner gives more)"
    );
    await pg.fill("#pf-nombre", "Vendedor de ruta");
    for (const p of ["ver:pos", "ver:ventas", "venta:crear", "cobro:registrar"]) await pg.check(`[data-p="${p}"]`);
    await pg.selectOption("#pf-alcance", "propias");
    const options = await pg.$$eval("#pf-inicio option", (els) => els.map((e) => (e as HTMLOptionElement).value));
    assert.deepEqual(
      options,
      ["inicio", "pos", "ventas"],
      `la pantalla inicial solo ofrece pantallas del perfil: ${JSON.stringify(options)}`
    );
    await pg.selectOption("#pf-inicio", "pos");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => !document.querySelector("#pf-matriz"));
    let g = calls(fake, "routero_perfil_guardar").at(-1)![2]["p_perfil"];
    assert.ok(
      g["nombre"] === "Vendedor de ruta" &&
        g["alcance_ventas"] === "propias" &&
        g["pantalla_inicial"] === "pos" &&
        !("id" in g),
      JSON.stringify(g)
    );
    {
      const ord = [...g["permisos"]].sort();
      const expected = ["ver:inicio", "ver:pos", "ver:ventas", "venta:crear", "cobro:registrar"].sort();
      const equal = JSON.stringify(ord) === JSON.stringify(expected);
      const includes = ["ver:pos", "venta:crear", "cobro:registrar"].every((x) => g["permisos"].includes(x));
      assert.ok(equal || includes, JSON.stringify(g["permisos"]));
    }
    await pg.waitForFunction(() => document.querySelectorAll("#pf-lista .fila-lista").length === 4);
    step("Create profile: saved on the server with permissions, scope and start screen; appears in the list");
    // repeated name
    await pg.click("#pf-nuevo");
    await pg.waitForSelector("#pf-matriz");
    await pg.fill("#pf-nombre", "vendedor de RUTA");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => document.querySelector("#pf-error-m")!.textContent!.length > 0);
    assert.ok((await pg.innerText("#pf-error-m")).includes("Ya hay un perfil con ese nombre"));
    await pg.locator(".modal .modal-pie button", { hasText: "Cancelar" }).click();
    step("A repeated name is refused with a message in Spanish");
    // duplicate
    await pg.locator("#pf-lista .fila-lista", { hasText: "Vende sin extras" }).locator('[data-a="duplicar"]').click();
    await pg.waitForSelector("#pf-matriz");
    assert.equal(await pg.inputValue("#pf-nombre"), "Vende sin extras (copia)");
    assert.equal(await pg.locator("#pf-matriz input:checked").count(), BASIC.length);
    await pg.fill("#pf-nombre", "Copia de básico");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => document.querySelectorAll("#pf-lista .fila-lista").length === 5);
    step("Duplicate: opens a copy with the same permissions and saves it as a new profile");
    // rename
    await pg.locator("#pf-lista .fila-lista", { hasText: "Copia de básico" }).locator('[data-a="editar"]').click();
    await pg.waitForSelector("#pf-matriz");
    await pg.fill("#pf-nombre", "Básico renombrado");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => document.querySelector("#pf-lista")!.textContent!.includes("Básico renombrado"));
    g = calls(fake, "routero_perfil_guardar").at(-1)![2]["p_perfil"];
    assert.ok(g["id"] && g["version"] === 1 && g["nombre"] === "Básico renombrado", JSON.stringify(g));
    step("Rename: edits the existing profile sending its id and its version");
    // delete one not in use and check that one in use does not allow it
    await pg.locator("#pf-lista .fila-lista", { hasText: "Básico renombrado" }).locator('[data-a="eliminar"]').click();
    await pg.locator(".modal .modal-pie button", { hasText: "Eliminar" }).click();
    await pg.waitForFunction(() => !document.querySelector("#pf-lista")!.textContent!.includes("Básico renombrado"));
    assert.ok(calls(fake, "routero_perfil_eliminar").length);
    step("Delete: a profile without people is deleted; those in use have the button disabled");
    // invite choosing a profile
    await pg.waitForFunction(() => document.querySelectorAll("#eq-perfil option").length >= 4);
    const opts = await pg.$$eval("#eq-perfil option", (els) => els.map((e) => e.textContent));
    assert.ok(opts.includes("Vendedor de ruta") && opts.includes("Dueño"), JSON.stringify(opts));
    await pg.fill("#eq-correo", "nuevo@x.com");
    await pg.selectOption("#eq-perfil", { label: "Vendedor de ruta" });
    await pg.click("#eq-invitar");
    await pg.waitForSelector("#eq-pendientes .fila-lista"); // no code or link any more: the pending list shows the email
    const inv = calls(fake, "routero_invitar_perfil").at(-1)![2];
    assert.ok(
      inv["p_correo"] === "nuevo@x.com" &&
        inv["p_perfil"] === fake.perfiles.filter((p) => p["nombre"] === "Vendedor de ruta")[0]["id"],
      JSON.stringify(inv)
    );
    step("Invite: the invitation is created choosing the profile (routero_invitar_perfil with p_perfil)");
    errors.push(...errs);
    await ctx.close();
  }

  // ---------- 2) buttons by permission ----------
  const local_sale = async (pg: Page): Promise<string> => {
    await L.realProduct(pg);
    return pg.evaluate(() => {
      const D = LP.datos,
        p = D.productos().filter((p: any) => p.variantes.some((v: any) => !v.sinPrecio && v.precio > 0))[0],
        v = p.variantes.filter((v: any) => !v.sinPrecio && v.precio > 0)[0];
      const r = D.registrarVenta(
        {
          tipo: "venta",
          clienteId: "CL-0000",
          lineas: [{ productoId: p.id, varianteId: v.id, descripcion: "x", cajas: 1, precio: v.precio }],
        },
        { metodo: "Crédito" }
      );
      return r.venta.id;
    });
  };
  const results: Record<string, Record<string, number>> = {};
  for (const [email, who] of [
    ["total@x.com", "con permisos"],
    ["basico@x.com", "sin permisos"],
  ]) {
    const { ctx, pg, errores: errs } = await L.newSession(nav, fake);
    await L.signIn(pg, url, email, "clave1234");
    await pg.waitForSelector("body.listo");
    const vid = await local_sale(pg);
    await pg.evaluate((v) => {
      location.hash = "#/ventas/" + v;
    }, vid);
    await pg.waitForSelector("[data-a=recibo]");
    const voidIt = await pg.locator("[data-a=anular]").count();
    const payment = await pg.locator("[data-a=pago]").count();
    await pg.evaluate(() => {
      location.hash = "#/pos/nueva";
    });
    await pg.waitForSelector("#pos-resultados");
    await pg
      .locator("#pos-resultados button.renglon-var:not(:has(.precio-por-definir))")
      .first()
      .locator(".crece")
      .click();
    await pg.waitForSelector("#sv-agregar");
    const sv_ro = await pg.locator("#sv-precio[readonly]").count();
    await pg.click("#sv-agregar");
    await pg.waitForSelector("#pos-lineas .lt-fila[data-i]");
    const desc = await pg.locator("#pos-desc").count();
    const fixed_price = await pg.locator("#pos-lineas [data-precio-fijo]").count();
    await pg.locator("#pos-lineas .lt-abrir").first().click();
    await pg.waitForSelector("#le-guardar");
    const price_input = await pg.locator("#le-precio:not([readonly])").count();
    await pg.keyboard.press("Escape");
    await pg.waitForSelector("#le-guardar", { state: "detached" }); // the price is edited in the line editor
    await pg.evaluate(() => {
      location.hash = "#/clientes";
    });
    await pg.waitForSelector("#c-tabla");
    const new_cust = await pg.locator('a[href="#/clientes/nuevo"]').count();
    await pg.evaluate(() => {
      location.hash = "#/clientes/CL-0000";
    });
    await pg.waitForTimeout(300);
    results[who] = {
      anular: voidIt,
      pago: payment,
      desc,
      precio_input: price_input,
      precio_fijo: fixed_price,
      sv_ro,
      nuevo_cli: new_cust,
    };
    errors.push(...errs);
    await ctx.close();
  }
  const a = results["con permisos"];
  const b = results["sin permisos"];
  const ab = JSON.stringify([a, b]);
  assert.ok(a["anular"] === 1 && b["anular"] === 0, ab);
  step("Anular: aparece solo con venta:anular");
  assert.ok(
    a["desc"] === 1 && a["precio_input"] === 1 && a["precio_fijo"] === 0 && a["sv_ro"] === 0,
    JSON.stringify(a)
  );
  assert.ok(
    b["desc"] === 0 && b["precio_input"] === 0 && b["precio_fijo"] === 1 && b["sv_ro"] === 1,
    JSON.stringify(b)
  );
  step(
    "Point of sale: editable price and discount only with venta:cambiar_precio; without it the price is the list one and there is no discount"
  );
  assert.ok(a["nuevo_cli"] === 1 && b["nuevo_cli"] === 0, ab);
  step("Clientes: 'Nuevo cliente' aparece solo con clientes:editar");
  assert.ok(a["pago"] === 1 && b["pago"] === 0, ab);
  step("Registrar pago: aparece solo con cobro:registrar");

  // ---------- 3) no external traffic or errors ----------
  assert.ok(!fake.externas.length, JSON.stringify(fake.externas.slice(0, 5)));
  assert.ok(!errors.length, `Errores de consola: ${JSON.stringify(errors.slice(0, 5))}`);
  step("0 requests to other servers and 0 console errors");
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== perfiles: ${routes[c]} ==`);
      try {
        await run(c, "file://" + routes[c], nav);
        console.log("  OK");
      } catch (e) {
        failures++;
        console.log(`  FAIL: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!failures ? "ALL GREEN" : `${failures} with failures`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
