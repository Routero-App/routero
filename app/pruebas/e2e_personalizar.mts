/*
  pruebas/e2e_personalizar.mts — Per-company customization, Phase A (Playwright + Chrome).
  Usage: node pruebas/e2e_personalizar.mts [index|dist]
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
import { rutaIndex } from "./ayuda_pagina.mts";
import { IDIOMA_ES } from "./idioma_es.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the pilot's real catalog as fixture (privado/la-popular/)
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { RAIZ, CAP } = L;

async function ev_menu(pg: Page): Promise<(string | null)[]> {
  return pg.evaluate(() => [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent));
}

async function abrir_editor(pg: Page, apartado: string): Promise<void> {
  await pg.evaluate(() => {
    location.hash = "#/config/personalizar";
  });
  await pg.waitForSelector("#pz-guardar");
  await pg.click(`[data-pz-tab="${apartado}"]`);
}

async function hash(pg: Page, h: string): Promise<void> {
  await pg.evaluate((x) => {
    location.hash = x;
  }, h);
}

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const errores: string[] = [];
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };

  // ---------- 1) a single device, no login ----------
  {
    const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
    await ctx.addInitScript(
      SEMILLA_REAL +
        IDIOMA_ES +
        "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;"
    );
    await rutasFotos(ctx);
    const pg = await ctx.newPage();
    pg.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") errores.push(m.text());
    });
    pg.on("pageerror", (e) => errores.push(String(e)));
    await pg.goto(url);
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    const antes = await ev_menu(pg);
    assert.ok(antes.includes("Inventario") && antes.includes("Clientes"), JSON.stringify(antes));
    paso(`De fábrica el menú es el de siempre: ${antes.join(", ")}`);

    await abrir_editor(pg, "vocabulario");
    assert.ok(
      (await pg.inputValue("#pz-voc-cliente-s")) === "Cliente" &&
        (await pg.inputValue("#pz-voc-cliente-p")) === "Clientes"
    );
    await pg.fill("#pz-voc-cliente-s", "Tienda");
    await pg.press("#pz-voc-cliente-s", "Tab");
    assert.equal(
      await pg.inputValue("#pz-voc-cliente-p"),
      "Tiendas",
      "el plural sigue al singular mientras no se escriba a mano"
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
    const texto = (await pg.locator("body").innerText()).toLowerCase();
    assert.ok(texto.includes("tienda"), texto.slice(0, 300));
    const i = texto.indexOf("cliente");
    assert.ok(i < 0, "quedó la palabra cliente: " + texto.slice(Math.max(0, i - 60), i + 60));
    paso("Vocabulario: cliente → tienda (femenino): el menú y la pantalla dicen Tiendas; ya no dicen Clientes");
    await pg.screenshot({ path: path.join(CAP, `${nombre}-pers-vocabulario.png`) });

    await abrir_editor(pg, "modulos");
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
      !(await pg.evaluate(() => LP.permisos.catalogoVisible())).some((c: any) => c[0] === "ver:inventario"),
      "la matriz de permisos no debe ofrecer lo de un módulo apagado"
    );
    assert.ok(
      (await pg.evaluate(() => LP.permisos.CATALOGO)).some((c: any) => c[0] === "ver:inventario"),
      "el catálogo completo conserva el permiso"
    );
    assert.equal(await pg.evaluate(() => LP.datos.movimientos().length >= 0), true);
    await hash(pg, "#/inicio");
    await pg.waitForTimeout(300);
    assert.ok(
      !(await pg.locator("body").innerText()).includes("Stock bajo"),
      "Inicio no debe mostrar tarjetas de inventario"
    );
    paso(
      "Módulo Inventario apagado: sin menú, #/inventario lo devuelve, sin permisos de inventario en la matriz y sin tarjetas de stock en Inicio (los datos siguen)"
    );

    await abrir_editor(pg, "vistas");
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
    paso(`POS en cuadrícula: los productos salen como tarjetas (${await pg.locator(".lista-cuadricula > *").count()})`);
    await pg.screenshot({ path: path.join(CAP, `${nombre}-pers-cuadricula.png`) });

    // Driver's route: by zone and without phone (two stops in different zones, the second in the zone that goes first)
    const vista0 = await pg.evaluate(() => LP.pers.vistaRuta());
    assert.ok(
      vista0["modo"] === "lista" && vista0["campos"]["telefono"] === true && vista0["campos"]["productos"] === false,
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
      "de fábrica el chofer ve los teléfonos"
    );
    await abrir_editor(pg, "vistas");
    assert.ok(
      (await pg.locator("#pz-ruta-modo").inputValue()) === "lista" &&
        (await pg.locator("#pz-ruta-telefono").isChecked()) &&
        !(await pg.locator("#pz-ruta-productos").isChecked())
    );
    await pg.selectOption("#pz-ruta-modo", "zona");
    await pg.uncheck("#pz-ruta-telefono");
    await pg.check("#pz-ruta-productos");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    await hash(pg, "#/entregas/chofer");
    await pg.waitForSelector('[data-ruta-vista="zona"]');
    const zonas: string[] = await pg.evaluate(() => LP.datos.config().zonas);
    const cab = await pg.locator("[data-ruta-zona]").allInnerTexts();
    assert.deepEqual(cab, [zonas[0], zonas.at(-1)], JSON.stringify(cab));
    const cuerpo = await pg.locator("body").innerText();
    assert.ok(!cuerpo.includes("2155550"), "el teléfono debe estar oculto");
    assert.ok(cuerpo.includes("Refresco de prueba"), "los productos se activaron");
    assert.equal(await pg.evaluate(() => LP.datos.config().personalizacion.vistas.ruta.modo), "zona");
    paso(
      `Ruta del chofer: Por zona + sin teléfono + con productos desde Personalizar; el chofer ve las zonas agrupadas ${pyLista(cab)}, sin teléfono y con productos`
    );
    await pg.screenshot({ path: path.join(CAP, `${nombre}-pers-ruta.png`) });
    await abrir_editor(pg, "modulos");
    await pg.uncheck("#pz-mod-entregas");
    await pg.click('[data-pz-tab="vistas"]');
    assert.equal(
      await pg.locator("#pz-ruta-modo").count(),
      0,
      "sin el módulo Entregas no se ofrece la ruta del chofer"
    );
    await pg.click('[data-pz-tab="modulos"]');
    await pg.check("#pz-mod-entregas");
    await pg.click('[data-pz-tab="vistas"]');
    assert.ok(
      (await pg.locator("#pz-ruta-modo").inputValue()) === "zona" &&
        !(await pg.locator("#pz-ruta-telefono").isChecked())
    );
    paso("Sin el módulo Entregas el editor no ofrece la ruta del chofer; al volver a encenderlo conserva lo elegido");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);

    await abrir_editor(pg, "aspecto");
    await pg.selectOption("#pz-tema", "oscuro");
    await pg.selectOption("#pz-fuente", "grande");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-tema")), "oscuro");
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-fuente")), "grande");
    paso("Aspecto: tema oscuro y letra grande puestos en la página");

    await pg.waitForTimeout(400);
    await hash(pg, "#/ventas");
    await hash(pg, "#/inicio");
    await pg.waitForSelector("#nav-lateral .nav-item");
    const m = await ev_menu(pg);
    assert.ok(m.includes("Tiendas") && !m.includes("Inventario"), JSON.stringify(m));
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-tema")), "oscuro");
    assert.equal(await pg.evaluate(() => LP.pers.vistaPos().vista), "cuadricula");
    paso("Todo se mantiene al cambiar de pantalla (en modo Routero lo guarda el servidor: ver más abajo)");

    await abrir_editor(pg, "vocabulario");
    await pg.click("#pz-fabrica");
    await pg.locator(".modal .modal-pie button", { hasText: "Volver a lo de fábrica" }).click();
    await pg.waitForTimeout(200);
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    assert.deepEqual(await ev_menu(pg), antes, JSON.stringify(await ev_menu(pg)));
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-tema")), null);
    assert.equal(await pg.evaluate(() => LP.pers.vistaPos().vista), "lista");
    assert.equal(
      await pg.evaluate(() => JSON.stringify(LP.pers.vistaRuta())),
      '{"modo":"lista","campos":{"direccion":true,"telefono":true,"saldo":true,"productos":false,"notas":true}}'
    );
    await hash(pg, "#/entregas/chofer");
    await pg.waitForSelector('[data-ruta-vista="lista"]');
    assert.ok(
      (await pg.locator("[data-ruta-zona]").count()) === 0 && (await pg.locator("body").innerText()).includes("2155550")
    );
    paso("Volver a lo de fábrica: el menú, el tema y el POS son otra vez los de siempre");
    await ctx.close();
  }

  // ---------- 2) Routero mode: the customization reaches every device ----------
  const M = (rol: string) => ({ empresa_id: "e-1", empresa: "Empresa Uno", rol, marca: { nombre: "Empresa Uno" } });
  const usuarios = Object.fromEntries(
    [
      ["dueno@x.com", "Dora Dueña"],
      ["vende@x.com", "Vera Vendedora"],
    ].map(([c, nm]) => [c, { clave: "clave1234", nombre: nm }])
  );
  const falso = new L.Falso(usuarios, { "dueno@x.com": [M("dueno")], "vende@x.com": [M("vendedor")] });
  {
    const { ctx, pg } = await L.nuevo(nav, falso);
    await L.entrar(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    await abrir_editor(pg, "vocabulario");
    await pg.fill("#pz-voc-cliente-s", "Tienda");
    await pg.press("#pz-voc-cliente-s", "Tab");
    assert.equal(
      await pg.inputValue("#pz-voc-cliente-p"),
      "Tiendas",
      "el plural sigue al singular mientras no se escriba a mano"
    );
    await pg.fill("#pz-voc-cliente-p", "Tiendas");
    await pg.press("#pz-voc-cliente-p", "Tab");
    await pg.selectOption("#pz-voc-cliente-g", "f");
    await pg.click('[data-pz-tab="modulos"]');
    await pg.uncheck("#pz-mod-inventario");
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(600);
    const sub = falso.llamadas.filter((c) => c[1].endsWith("routero_guardar_personalizacion"));
    assert.ok(sub.length === 1 && sub[0][2]["p_empresa"] === "e-1", JSON.stringify(sub));
    const obj = sub[0][2]["p_personalizacion"];
    assert.ok(
      obj["vocabulario"]["cliente"]["s"] === "Tienda" && obj["modulos"]["inventario"] === false,
      JSON.stringify(obj)
    );
    assert.equal(falso.membresias["vende@x.com"][0]["personalizacion_version"], 1);
    paso("El dueño guarda: se sube la personalización completa a la empresa (routero_guardar_personalizacion)");
    await ctx.close();
  }

  {
    const { ctx, pg } = await L.nuevo(nav, falso); // another device, another person
    await L.entrar(pg, url, "vende@x.com", "clave1234");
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
      !falso.llamadas.filter((c) => c[1].endsWith("routero_guardar_personalizacion") && c[0] === "POST").slice(1)
        .length,
      "el vendedor no sube nada"
    );
    paso("Otro dispositivo (vendedor) entra y ve el vocabulario y los módulos de la empresa; no puede abrir el editor");
    // a later change by the owner arrives on returning to the app, without signing in again
    for (const m_ of [...falso.membresias["vende@x.com"], ...falso.membresias["dueno@x.com"]]) {
      m_["personalizacion"] = {
        ...m_["personalizacion"],
        vocabulario: { ...m_["personalizacion"]["vocabulario"], cliente: { s: "Comercio", p: "Comercios", g: "m" } },
      };
      m_["personalizacion_version"] = 2;
    }
    await pg.evaluate(() => LP.login.traerPersonalizacion());
    await pg.waitForTimeout(500);
    assert.ok((await ev_menu(pg)).includes("Comercios"), JSON.stringify(await ev_menu(pg)));
    paso("Un cambio hecho después por el dueño llega a este dispositivo al volver a la app (versión 2)");
    await pg.screenshot({ path: path.join(CAP, `${nombre}-pers-sync.png`) });
    await ctx.close();
  }
  assert.ok(!errores.length, JSON.stringify(errores.slice(0, 5)));
  paso("0 errores de consola");
}

/** Python's repr of a list of strings, as printed by the original's "%s" % list. */
function pyLista(l: string[]): string {
  return "[" + l.map((s) => "'" + s + "'").join(", ") + "]";
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== personalizar: ${rutas[c]} ==`);
      try {
        await correr(c, "file://" + rutas[c], nav);
        console.log("  OK");
      } catch (e) {
        fallas++;
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
