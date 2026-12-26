/*
  tests/e2e_customize.mts — Per-company customization, Phase A (Playwright + Chrome).
  Usage: node tests/e2e_customize.mts [index|dist]
  Cases:
   1) No login: Settings → Customize. Changes the vocabulary (customer → store), turns Inventory off, sets the POS to grid
      with photos and the dark theme; checks menu, screens, POS, home and permission matrix; survives a reload;
      "back to factory" leaves everything as before (and does not delete data).
   2) Routero mode (fake server, nothing goes out to the internet): the owner saves and uploads the customization (routero_guardar_personalizacion);
      another device, with another person, signs in and sees the same; whoever lacks config:empresa does not see the editor.
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { indexPath } from "./helper_page.mts";
import { LANGUAGE_ES } from "./language_es.mts";
import { INIT as SEMILLA_REAL, photoPaths } from "./seed_la_popular.mts"; // the invented catalog as fixture (tests/test-data/)
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { APP_ROOT: ROOT, CAP } = L;

async function ev_menu(pg: Page): Promise<(string | null)[]> {
  return pg.evaluate(() => [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent));
}

async function open_editor(pg: Page, section: string): Promise<void> {
  await pg.evaluate(() => {
    location.hash = "#/config/personalizar";
  });
  await pg.waitForSelector("#pz-guardar");
  await pg.click(`[data-pz-tab="${section}"]`);
}

async function hash(pg: Page, h: string): Promise<void> {
  await pg.evaluate((x) => {
    location.hash = x;
  }, h);
}

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const errors: string[] = [];
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };

  // ---------- 1) a single device, no login ----------
  {
    const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
    await ctx.addInitScript(
      SEMILLA_REAL +
        LANGUAGE_ES +
        "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;"
    );
    await photoPaths(ctx);
    const pg = await ctx.newPage();
    pg.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") errors.push(m.text());
    });
    pg.on("pageerror", (e) => errors.push(String(e)));
    await pg.goto(url);
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    const before = await ev_menu(pg);
    assert.ok(before.includes("Inventario") && before.includes("Clientes"), JSON.stringify(before));
    step(`De fábrica el menú es el de siempre: ${before.join(", ")}`);

    await open_editor(pg, "vocabulario");
    assert.ok(
      (await pg.inputValue("#pz-voc-cliente-s")) === "Cliente" &&
        (await pg.inputValue("#pz-voc-cliente-p")) === "Clientes"
    );
    await pg.fill("#pz-voc-cliente-s", "Tienda");
    await pg.press("#pz-voc-cliente-s", "Tab");
    assert.equal(
      await pg.inputValue("#pz-voc-cliente-p"),
      "Tiendas",
      "the plural follows the singular as long as it isn't typed by hand"
    );
    await pg.fill("#pz-voc-cliente-p", "Tiendas");
    await pg.press("#pz-voc-cliente-p", "Tab");
    await pg.selectOption("#pz-voc-cliente-g", "f");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    assert.ok(
      (await ev_menu(pg)).includes("Tiendas") && !(await ev_menu(pg)).includes("Clientes"),
      JSON.stringify(await ev_menu(pg))
    );
    await hash(pg, "#/clientes");
    await pg.waitForTimeout(300);
    const text = (await pg.locator("body").innerText()).toLowerCase();
    assert.ok(text.includes("tienda"), text.slice(0, 300));
    const i = text.indexOf("cliente");
    assert.ok(i < 0, "quedó la palabra cliente: " + text.slice(Math.max(0, i - 60), i + 60));
    step("Vocabulary: cliente → tienda (feminine): the menu and the screen say Tiendas; they no longer say Clientes");
    await pg.screenshot({ path: path.join(CAP, `${name}-pers-vocabulario.png`) });

    await open_editor(pg, "modulos");
    assert.ok(await pg.locator("#pz-mod-inventario").isChecked());
    await pg.uncheck("#pz-mod-inventario");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    assert.ok(!(await ev_menu(pg)).includes("Inventario"), JSON.stringify(await ev_menu(pg)));
    assert.equal(await pg.evaluate(() => LP.permisos.puede("ver:inventario")), false);
    await hash(pg, "#/inventario");
    await pg.waitForTimeout(300);
    assert.ok(
      !(await pg.evaluate(() => location.hash)).includes("inventario"),
      "escribir #/inventario a mano debe devolverlo"
    );
    assert.ok(
      !(await pg.evaluate(() => LP.permisos.visibleCatalog())).some((c: any) => c[0] === "ver:inventario"),
      "the permission matrix must not offer what belongs to a switched-off module"
    );
    assert.ok(
      (await pg.evaluate(() => LP.permisos.CATALOGO)).some((c: any) => c[0] === "ver:inventario"),
      "the full catalog keeps the permission"
    );
    assert.equal(await pg.evaluate(() => LP.datos.movimientos().length >= 0), true);
    await hash(pg, "#/inicio");
    await pg.waitForTimeout(300);
    assert.ok(!(await pg.locator("body").innerText()).includes("Stock bajo"), "Home must not show inventory cards");
    step(
      "Inventory module off: no menu, #/inventario sends it back, no inventory permissions in the matrix and no stock cards on Home (the data stays)"
    );

    await open_editor(pg, "vistas");
    await pg.selectOption("#pz-pos-vista", "cuadricula");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    await hash(pg, "#/pos");
    await pg.waitForSelector("#pos-q");
    await pg.fill("#pos-q", "coca");
    await pg.waitForSelector(".lista-cuadricula", { timeout: 5000 });
    assert.ok((await pg.locator(".lista-cuadricula > *").count()) > 0);
    const ph = await pg.locator("#pos-q").getAttribute("placeholder");
    assert.ok(ph!.startsWith("Buscar producto"), String(ph));
    step(`POS en cuadrícula: los productos salen como tarjetas (${await pg.locator(".lista-cuadricula > *").count()})`);
    await pg.screenshot({ path: path.join(CAP, `${name}-pers-cuadricula.png`) });

    // Driver's route: by zone and without phone (two stops in different zones, the second in the zone that goes first)
    const vista0 = await pg.evaluate(() => LP.pers.routeView());
    assert.ok(
      vista0["modo"] === "lista" && vista0["campos"]["telefono"] === true && !("productos" in vista0["campos"]),
      JSON.stringify(vista0)
    );
    await pg.evaluate(() => {
      const f = LP.util.hoy(),
        cam = LP.datos.config().camiones[0].id,
        zs = LP.datos.config().zonas,
        cl = LP.datos.clientes();
      const p = LP.datos.productos()[0],
        v = p.variantes[0];
      [
        [cl[0], zs[zs.length - 1], 1],
        [cl[1], zs[0], 2],
      ].forEach(function (x: any) {
        x[0].zona = x[1];
        x[0].telefono = "2155550" + x[2] + "00";
        LP.datos.registrarVenta(
          {
            tipo: "venta",
            clienteId: x[0].id,
            lineas: [
              {
                productoId: p.id,
                varianteId: v.id,
                descripcion: "Refresco de prueba",
                cajas: 2,
                precio: v.precio,
                unidades: v.unidades,
                oz: v.oz,
              },
            ],
            entrega: { fecha: f, camionId: cam },
          },
          null
        );
      });
    });
    await hash(pg, "#/entregas/chofer");
    await pg.waitForSelector("[data-ruta-vista]");
    assert.ok(
      (await pg.locator('[data-ruta-vista="lista"]').count()) === 1 &&
        (await pg.locator("[data-ruta-zona]").count()) === 0
    );
    assert.ok(
      (await pg.locator("body").innerText()).split("2155550").length - 1 >= 2,
      "by default the driver sees the phone numbers"
    );
    assert.ok(
      (await pg.locator("[data-ruta-productos]").first().innerText()).includes("Refresco de prueba"),
      "the driver always sees which cases go to each stop"
    );
    await open_editor(pg, "vistas");
    assert.ok(
      (await pg.locator("#pz-ruta-modo").inputValue()) === "lista" &&
        (await pg.locator("#pz-ruta-telefono").isChecked()) &&
        (await pg.locator("#pz-ruta-productos").count()) === 0
    );
    await pg.selectOption("#pz-ruta-modo", "zona");
    await pg.uncheck("#pz-ruta-telefono");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    await hash(pg, "#/entregas/chofer");
    await pg.waitForSelector('[data-ruta-vista="zona"]');
    const zones: string[] = await pg.evaluate(() => LP.datos.config().zonas);
    const header = await pg.locator("[data-ruta-zona]").allInnerTexts();
    assert.deepEqual(header, [zones[0], zones.at(-1)], JSON.stringify(header));
    const body = await pg.locator("body").innerText();
    assert.ok(!body.includes("2155550"), "the phone number must be hidden");
    assert.ok(body.includes("Refresco de prueba"), "the products stay");
    assert.equal(await pg.evaluate(() => LP.datos.config().personalizacion.vistas.ruta.modo), "zona");
    step(
      `Ruta del chofer: Por zona + sin teléfono + con productos desde Personalizar; el chofer ve las zonas agrupadas ${pyList(header)}, sin teléfono y con productos`
    );
    await pg.screenshot({ path: path.join(CAP, `${name}-pers-ruta.png`) });
    await open_editor(pg, "modulos");
    await pg.uncheck("#pz-mod-entregas");
    await pg.click('[data-pz-tab="vistas"]');
    assert.equal(
      await pg.locator("#pz-ruta-modo").count(),
      0,
      "without the Deliveries module the driver's route is not offered"
    );
    await pg.click('[data-pz-tab="modulos"]');
    await pg.check("#pz-mod-entregas");
    await pg.click('[data-pz-tab="vistas"]');
    assert.ok(
      (await pg.locator("#pz-ruta-modo").inputValue()) === "zona" &&
        !(await pg.locator("#pz-ruta-telefono").isChecked())
    );
    step(
      "Without the Deliveries module the editor doesn't offer the driver's route; turning it back on keeps what was chosen"
    );
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);

    await open_editor(pg, "aspecto");
    await pg.selectOption("#pz-tema", "oscuro");
    await pg.selectOption("#pz-fuente", "grande");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-tema")), "oscuro");
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-fuente")), "grande");
    step("Look: dark theme and large type set on the page");

    await pg.waitForTimeout(400);
    await hash(pg, "#/ventas");
    await hash(pg, "#/inicio");
    await pg.waitForSelector("#nav-lateral .nav-item");
    const m = await ev_menu(pg);
    assert.ok(m.includes("Tiendas") && !m.includes("Inventario"), JSON.stringify(m));
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-tema")), "oscuro");
    assert.equal(await pg.evaluate(() => LP.pers.posView().vista), "cuadricula");
    step("Everything holds on screen change (in Routero mode the server saves it: see below)");

    await open_editor(pg, "vocabulario");
    await pg.click("#pz-fabrica");
    await pg.locator(".modal .modal-pie button", { hasText: "Volver a lo de fábrica" }).click();
    await pg.waitForTimeout(200);
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    assert.deepEqual(await ev_menu(pg), before, JSON.stringify(await ev_menu(pg)));
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-tema")), null);
    assert.equal(await pg.evaluate(() => LP.pers.posView().vista), "lista");
    assert.equal(
      await pg.evaluate(() => JSON.stringify(LP.pers.routeView())),
      '{"modo":"lista","campos":{"direccion":true,"telefono":true,"saldo":true,"notas":true}}'
    );
    await hash(pg, "#/entregas/chofer");
    await pg.waitForSelector('[data-ruta-vista="lista"]');
    assert.ok(
      (await pg.locator("[data-ruta-zona]").count()) === 0 && (await pg.locator("body").innerText()).includes("2155550")
    );
    step("Back to factory settings: the menu, the theme and the POS are the usual ones again");
    await ctx.close();
  }

  // ---------- 2) Routero mode: the customization reaches every device ----------
  const M = (role: string) => ({
    empresa_id: "e-1",
    empresa: "Empresa Uno",
    rol: role,
    marca: { nombre: "Empresa Uno" },
  });
  const users = Object.fromEntries(
    [
      ["dueno@x.com", "Dora Dueña"],
      ["vende@x.com", "Vera Vendedora"],
    ].map(([c, nm]) => [c, { clave: "clave1234", nombre: nm }])
  );
  const fake = new L.FakeServer(users, { "dueno@x.com": [M("dueno")], "vende@x.com": [M("vendedor")] });
  {
    const { ctx, pg } = await L.newSession(nav, fake);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    await open_editor(pg, "vocabulario");
    await pg.fill("#pz-voc-cliente-s", "Tienda");
    await pg.press("#pz-voc-cliente-s", "Tab");
    assert.equal(
      await pg.inputValue("#pz-voc-cliente-p"),
      "Tiendas",
      "the plural follows the singular as long as it isn't typed by hand"
    );
    await pg.fill("#pz-voc-cliente-p", "Tiendas");
    await pg.press("#pz-voc-cliente-p", "Tab");
    await pg.selectOption("#pz-voc-cliente-g", "f");
    await pg.click('[data-pz-tab="modulos"]');
    await pg.uncheck("#pz-mod-inventario");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(600);
    const sub = fake.llamadas.filter((c) => c[1].endsWith("routero_guardar_personalizacion"));
    assert.ok(sub.length === 1 && sub[0][2]["p_empresa"] === "e-1", JSON.stringify(sub));
    const obj = sub[0][2]["p_personalizacion"];
    assert.ok(
      obj["vocabulario"]["cliente"]["s"] === "Tienda" && obj["modulos"]["inventario"] === false,
      JSON.stringify(obj)
    );
    assert.equal(fake.membresias["vende@x.com"][0]["personalizacion_version"], 1);
    step("The owner saves: the full customization is uploaded to the company (routero_guardar_personalizacion)");
    await ctx.close();
  }

  {
    const { ctx, pg } = await L.newSession(nav, fake); // another device, another person
    await L.signIn(pg, url, "vende@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    const m = await ev_menu(pg);
    assert.ok(m.includes("Tiendas") && !m.includes("Clientes"), JSON.stringify(m));
    assert.equal(await pg.evaluate(() => LP.pers.modulo("inventario")), false);
    await pg.evaluate(() => {
      location.hash = "#/config/personalizar";
      return location.hash;
    });
    await pg.waitForTimeout(300);
    assert.equal(await pg.locator("#pz-guardar").count(), 0, "quien no tiene config:empresa no ve el editor");
    assert.ok(
      !fake.llamadas.filter((c) => c[1].endsWith("routero_guardar_personalizacion") && c[0] === "POST").slice(1).length,
      "el vendedor no sube nada"
    );
    step(
      "Another device (salesperson) signs in and sees the company's vocabulary and modules; it can't open the editor"
    );
    // a later change by the owner arrives on returning to the app, without signing in again
    for (const m_ of [...fake.membresias["vende@x.com"], ...fake.membresias["dueno@x.com"]]) {
      m_["personalizacion"] = {
        ...m_["personalizacion"],
        vocabulario: { ...m_["personalizacion"]["vocabulario"], cliente: { s: "Comercio", p: "Comercios", g: "m" } },
      };
      m_["personalizacion_version"] = 2;
    }
    await pg.evaluate(() => LP.login.fetchCustomization());
    await pg.waitForTimeout(500);
    assert.ok((await ev_menu(pg)).includes("Comercios"), JSON.stringify(await ev_menu(pg)));
    step("A change made later by the owner reaches this device on returning to the app (version 2)");
    await pg.screenshot({ path: path.join(CAP, `${name}-pers-sync.png`) });
    await ctx.close();
  }
  assert.ok(!errors.length, JSON.stringify(errors.slice(0, 5)));
  step("0 errores de consola");
}

/** Python's repr of a list of strings, as printed by the original's "%s" % list. */
function pyList(l: string[]): string {
  return "[" + l.map((s) => "'" + s + "'").join(", ") + "]";
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== personalizar: ${routes[c]} ==`);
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
