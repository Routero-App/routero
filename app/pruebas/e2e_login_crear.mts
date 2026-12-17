/*
  pruebas/e2e_login_crear.mts — link from the sales site: ?crear=1 (or #crear) opens the "Crear cuenta" tab directly.
  Simulated Supabase (the same fake server as e2e_login.mts): the real one is never touched.
  Cases: no parameter → Iniciar sesión · ?crear=1 → Crear cuenta and the parameter is removed from the address (other parameters are kept) ·
  #crear → Crear cuenta · an invitation has priority · no free trial available (account / network): the sign-up asks first (Not now creates nothing, Create anyway does) · with a session started it does not open the sign-up · 0 console errors · 0 external requests.
  Usage: node pruebas/e2e_login_crear.mts [index|dist]
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import { Falso, nuevo, RAIZ, type Nuevo } from "./e2e_login.mts";

async function correr(url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const usuarios = { "dueno@x.com": { clave: "clave1234", nombre: "Dora Dueña" } };
  const membresias = {
    "dueno@x.com": [{ empresa_id: "e-1", empresa: "Empresa Uno", rol: "dueno", marca: { nombre: "Empresa Uno" } }],
  };
  const falso = new Falso(usuarios, membresias);
  const errores: string[] = [];

  const abrir = async (sufijo: string): Promise<Nuevo> => {
    const r = await nuevo(nav, falso);
    await r.pg.goto(url + sufijo);
    await r.pg.waitForSelector("#login");
    return r;
  };

  {
    const { ctx, pg, errores: errs } = await abrir("");
    await pg.waitForSelector("#lg-correo");
    assert.ok((await pg.locator("#lg-entrar").count()) === 1 && (await pg.locator("#lg-crear-ok").count()) === 0);
    paso("Sin parámetro: abre Iniciar sesión (como siempre)");
    errores.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await abrir("?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await expect(pg.locator("#lg-tab-crear")).toHaveAttribute("aria-selected", "true");
    await expect(pg.locator("#lg-tab-entrar")).toHaveAttribute("aria-selected", "false");
    assert.ok((await pg.locator("#lg-empresa").count()) === 1 && (await pg.locator("#lg-entrar").count()) === 0);
    assert.equal(await pg.evaluate(() => location.search), "");
    await pg.reload();
    await pg.waitForSelector("#lg-correo");
    assert.equal(await pg.locator("#lg-entrar").count(), 1, "al recargar (sin el parámetro) vuelve a Iniciar sesión");
    paso(
      "?crear=1: abre directo Crear cuenta (pestaña activa, campo de empresa) y el parámetro se quita de la dirección"
    );
    errores.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await abrir("?utm=x&crear=1&b=2");
    await pg.waitForSelector("#lg-crear-ok");
    assert.equal(await pg.evaluate(() => location.search), "?utm=x&b=2");
    paso("Otros parámetros de la dirección se conservan");
    errores.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await abrir("#crear");
    await pg.waitForSelector("#lg-crear-ok");
    assert.equal(await pg.evaluate(() => location.hash), "");
    paso("#crear: abre directo Crear cuenta");
    errores.push(...errs);
    await ctx.close();
  }

  {
    // the old invitation link carries no meaning any more: ?crear=1 wins and nothing asks for a code
    const { ctx, pg, errores: errs } = await abrir("?crear=1&invitacion=ABCD1234EFGH5678#/invitacion/ABCD1234EFGH5678");
    await pg.waitForSelector("#lg-crear-ok");
    assert.equal(await pg.locator("#lg-codigo").count(), 0);
    paso("Un enlace de invitación con código ya no existe: ?crear=1 abre Crear cuenta y no se pide ningún código");
    errores.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await nuevo(nav, falso);
    await pg.goto(url);
    await pg.waitForSelector("#lg-correo");
    await pg.fill("#lg-correo", "dueno@x.com");
    await pg.fill("#lg-clave", "clave1234");
    await pg.click("#lg-entrar");
    await pg.waitForSelector("body.listo");
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("body.listo");
    await pg.waitForTimeout(500);
    assert.ok((await pg.locator("#login").count()) === 0 && (await pg.locator("#lg-crear-ok").count()) === 0);
    paso("Con la sesión ya iniciada, ?crear=1 no abre el alta: entra a la app");
    errores.push(...errs);
    await ctx.close();
  }

  for (const [motivo, texto] of [
    ["cuenta", "This account already used its free trial"],
    ["ip", "Free trials from this network are used up"],
  ] as const) {
    const f2 = new Falso({}, {});
    f2.sinPrueba = motivo;
    const creadas = () => f2.llamadas.filter((c) => c[1].endsWith("routero_crear_empresa"));
    const { ctx, pg, errores: errs } = await nuevo(nav, f2, "window.LP_IDIOMA_INICIAL = 'en';");
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await pg.fill("#lg-empresa", "Mi Empresa SA");
    await pg.fill("#lg-correo", "nueva@x.com");
    await pg.fill("#lg-clave", "clave1234");
    await pg.click("#lg-crear-ok");
    const dialogo = pg.locator('[role="dialog"]');
    await expect(dialogo).toContainText("No free trial available");
    await expect(dialogo).toContainText(texto);
    await expect(dialogo).toContainText("read-only until you pick a plan");
    assert.ok(f2.llamadas.some((c) => c[1].endsWith("routero_prueba_disponible")));
    assert.equal(creadas().length, 0, "the question comes before the company");
    // "Not now": session kept, no company, the "create a company" screen with the name kept
    await dialogo.getByRole("button", { name: "Not now" }).click();
    await pg.waitForSelector("#lg-empresa");
    await expect(pg.locator("#lg-empresa")).toHaveValue("Mi Empresa SA");
    assert.equal(creadas().length, 0, "Not now creates nothing");
    assert.ok(f2.llamadas.some((c) => c[1] === "/auth/v1/signup"));
    // from there, "Create anyway" creates it
    await pg.click("#lg-crear-ok");
    await expect(dialogo).toContainText("No free trial available");
    await dialogo.getByRole("button", { name: "Not now" }).click();
    await expect(pg.locator("#lg-empresa")).toHaveValue("Mi Empresa SA");
    assert.equal(creadas().length, 0, "Not now on the create-a-company screen stays on the same form");
    await pg.click("#lg-crear-ok");
    await dialogo.getByRole("button", { name: "Create anyway" }).click();
    await pg.waitForSelector("body.listo");
    assert.equal(creadas().length, 1);
    assert.equal(creadas()[0][2].p_nombre, "Mi Empresa SA");
    paso(
      `Sin prueba (${motivo}): el alta pregunta ANTES; "Not now" no crea nada y deja el nombre; "Create anyway" crea`
    );
    errores.push(...errs);
    await ctx.close();
  }

  {
    // the sign-up path with "Create anyway" straight from the first dialog, and a trial available = no dialog at all
    const f3 = new Falso({}, {});
    f3.sinPrueba = "cuenta";
    const { ctx, pg, errores: errs } = await nuevo(nav, f3, "window.LP_IDIOMA_INICIAL = 'en';");
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await pg.fill("#lg-empresa", "Otra SA");
    await pg.fill("#lg-correo", "otra@x.com");
    await pg.fill("#lg-clave", "clave1234");
    await pg.click("#lg-crear-ok");
    await pg.locator('[role="dialog"]').getByRole("button", { name: "Create anyway" }).click();
    await pg.waitForSelector("body.listo");
    assert.equal(f3.llamadas.filter((c) => c[1].endsWith("routero_crear_empresa")).length, 1);
    paso("Alta + Create anyway desde el primer diálogo: crea la empresa");
    errores.push(...errs);
    await ctx.close();

    const f4 = new Falso({}, {});
    const { ctx: ctx4, pg: pg4, errores: errs4 } = await nuevo(nav, f4, "window.LP_IDIOMA_INICIAL = 'en';");
    await pg4.goto(url + "?crear=1");
    await pg4.waitForSelector("#lg-crear-ok");
    await pg4.fill("#lg-empresa", "Con Prueba SA");
    await pg4.fill("#lg-correo", "conprueba@x.com");
    await pg4.fill("#lg-clave", "clave1234");
    await pg4.click("#lg-crear-ok");
    await pg4.waitForSelector("body.listo");
    assert.equal(await pg4.locator('[role="dialog"]').count(), 0);
    paso("Con prueba disponible no aparece ningún diálogo");
    errores.push(...errs4);
    await ctx4.close();
  }

  {
    /* The bare app address without a session goes to the website (tester, Dec 16). The built app is served at
       https://app.routerodispatch.com from the same folder; the website is a stand-in page. */
    const carpeta = path.dirname(new URL(url).pathname);
    const TIPOS: Record<string, string> = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
    };
    const publicarApp = async (ctx: BrowserContext) => {
      await ctx.route(/^https:\/\/app\.routerodispatch\.com\//, async (route, req) => {
        const ruta = new URL(req.url()).pathname;
        const f = path.join(carpeta, ruta === "/" ? path.basename(new URL(url).pathname) : ruta);
        if (!f.startsWith(carpeta) || !fs.existsSync(f) || !fs.statSync(f).isFile())
          return route.fulfill({ status: 404, body: "" });
        await route.fulfill({
          body: fs.readFileSync(f),
          contentType: TIPOS[path.extname(f)] || "application/octet-stream",
        });
      });
      await ctx.route(/^https:\/\/routerodispatch\.com\//, (route) =>
        route.fulfill({
          body: "<!doctype html><title>Routero website</title><h1>Routero website</h1>",
          contentType: "text/html",
        })
      );
    };
    {
      const { ctx, pg, errores: errs } = await nuevo(nav, falso);
      await publicarApp(ctx);
      await pg.goto("https://app.routerodispatch.com/");
      await pg.waitForURL("https://routerodispatch.com/");
      await expect(pg.locator("h1")).toHaveText("Routero website");
      paso("app.routerodispatch.com sin sesión ni nada en la dirección: va a la web de Routero (routerodispatch.com)");
      errores.push(...errs);
      await ctx.close();
    }
    for (const sufijo of ["?entrar=1", "#/ventas"]) {
      const { ctx, pg, errores: errs } = await nuevo(nav, falso);
      await publicarApp(ctx);
      await pg.goto("https://app.routerodispatch.com/" + sufijo);
      await pg.waitForSelector("#lg-correo");
      assert.ok(pg.url().startsWith("https://app.routerodispatch.com/"), pg.url());
      if (sufijo === "?entrar=1") assert.equal(pg.url(), "https://app.routerodispatch.com/");
      paso(
        `app.routerodispatch.com/${sufijo}: abre Iniciar sesión${sufijo === "?entrar=1" ? " y el parámetro se quita" : ""}`
      );
      errores.push(...errs);
      await ctx.close();
    }
    {
      const { ctx, pg, errores: errs } = await nuevo(nav, falso);
      await publicarApp(ctx);
      await pg.goto("https://app.routerodispatch.com/?entrar=1");
      await pg.fill("#lg-correo", "dueno@x.com");
      await pg.fill("#lg-clave", "clave1234");
      await pg.click("#lg-entrar");
      await pg.waitForSelector("body.listo");
      await pg.goto("https://app.routerodispatch.com/");
      await pg.waitForSelector("body.listo");
      assert.ok(pg.url().startsWith("https://app.routerodispatch.com/"), pg.url());
      paso("Con la sesión iniciada, la dirección sola entra a la app (no va a la web)");
      errores.push(...errs);
      await ctx.close();
    }
  }

  assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
  paso("0 peticiones fuera del servidor falso");
  assert.ok(!errores.length, JSON.stringify(errores.slice(0, 5)));
  paso("0 errores de consola");
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== login ?crear=1: ${rutas[c]} ==`);
      try {
        await correr("file://" + rutas[c], nav);
        console.log("  OK");
      } catch (e) {
        fallas += 1;
        console.log(`  FALLA: ${e instanceof Error ? e.message : String(e)}`);
        console.error(e);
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
