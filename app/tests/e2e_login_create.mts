/*
  tests/e2e_login_create.mts — link from the sales site: ?crear=1 (or #crear) opens the "Crear cuenta" tab directly.
  Simulated Supabase (the same fake server as e2e_login.mts): the real one is never touched.
  Cases: no parameter → Iniciar sesión · ?crear=1 → Crear cuenta and the parameter is removed from the address (other parameters are kept) ·
  #crear → Crear cuenta · an invitation has priority · no free trial available (account / network): the sign-up asks first (Not now creates nothing, Create anyway does) · with a session started it does not open the sign-up · 0 console errors · 0 external requests.
  Usage: node tests/e2e_login_create.mts [index|dist]
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import { FakeServer, newSession, APP_ROOT, type NewContext } from "./e2e_login.mts";

async function run(url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const users = { "dueno@x.com": { clave: "clave1234", nombre: "Dora Dueña" } };
  const memberships = {
    "dueno@x.com": [{ empresa_id: "e-1", empresa: "Empresa Uno", rol: "dueno", marca: { nombre: "Empresa Uno" } }],
  };
  const fake = new FakeServer(users, memberships);
  const errors: string[] = [];

  const open = async (suffix: string): Promise<NewContext> => {
    const r = await newSession(nav, fake);
    await r.pg.goto(url + suffix);
    await r.pg.waitForSelector("#login");
    return r;
  };

  {
    const { ctx, pg, errores: errs } = await open("");
    await pg.waitForSelector("#lg-correo");
    assert.ok((await pg.locator("#lg-entrar").count()) === 1 && (await pg.locator("#lg-crear-ok").count()) === 0);
    step("Without a parameter: opens Sign in (as always)");
    errors.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await open("?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await expect(pg.locator(".login-pie #lg-volver")).toBeVisible();
    assert.ok((await pg.locator("#lg-empresa").count()) === 1 && (await pg.locator("#lg-entrar").count()) === 0);
    assert.equal(await pg.evaluate(() => location.search), "");
    await pg.reload();
    await pg.waitForSelector("#lg-correo");
    assert.equal(
      await pg.locator("#lg-entrar").count(),
      1,
      "on reload (without the parameter) it goes back to Sign in"
    );
    step(
      "?crear=1: opens Create account directly (company field, «I already have an account» at the foot) and the parameter is removed from the address"
    );
    errors.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await open("?utm=x&crear=1&b=2");
    await pg.waitForSelector("#lg-crear-ok");
    assert.equal(await pg.evaluate(() => location.search), "?utm=x&b=2");
    step("Other parameters in the address are kept");
    errors.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await open("#crear");
    await pg.waitForSelector("#lg-crear-ok");
    assert.equal(await pg.evaluate(() => location.hash), "");
    step("#crear: abre directo Crear cuenta");
    errors.push(...errs);
    await ctx.close();
  }

  {
    // the old invitation link carries no meaning any more: ?crear=1 wins and nothing asks for a code
    const { ctx, pg, errores: errs } = await open("?crear=1&invitacion=ABCD1234EFGH5678#/invitacion/ABCD1234EFGH5678");
    await pg.waitForSelector("#lg-crear-ok");
    assert.equal(await pg.locator("#lg-codigo").count(), 0);
    step("An invitation link with a code no longer exists: ?crear=1 opens Create account and no code is asked for");
    errors.push(...errs);
    await ctx.close();
  }

  {
    const { ctx, pg, errores: errs } = await newSession(nav, fake);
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
    step("With the session already started, ?crear=1 doesn't open sign-up: it enters the app");
    errors.push(...errs);
    await ctx.close();
  }

  for (const [reason, text] of [
    ["cuenta", "This account already used its free trial"],
    ["ip", "Free trials from this network are used up"],
  ] as const) {
    const f2 = new FakeServer({}, {});
    f2.sinPrueba = reason;
    const created = () => f2.llamadas.filter((c) => c[1].endsWith("routero_crear_empresa"));
    const { ctx, pg, errores: errs } = await newSession(nav, f2, "window.LP_IDIOMA_INICIAL = 'en';");
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await pg.fill("#lg-empresa", "Mi Empresa SA");
    await pg.fill("#lg-correo", "nueva@x.com");
    await pg.fill("#lg-clave", "clave1234");
    await pg.click("#lg-crear-ok");
    const dialog = pg.locator('[role="dialog"]');
    await expect(dialog).toContainText("No free trial available");
    await expect(dialog).toContainText(text);
    await expect(dialog).toContainText("read-only until you pick a plan");
    assert.ok(f2.llamadas.some((c) => c[1].endsWith("routero_prueba_disponible")));
    assert.equal(created().length, 0, "the question comes before the company");
    // "Not now": session kept, no company, the "create a company" screen with the name kept
    await dialog.getByRole("button", { name: "Not now" }).click();
    await pg.waitForSelector("#lg-empresa");
    await expect(pg.locator("#lg-empresa")).toHaveValue("Mi Empresa SA");
    assert.equal(created().length, 0, "Not now creates nothing");
    assert.ok(f2.llamadas.some((c) => c[1] === "/auth/v1/signup"));
    // from there, "Create anyway" creates it
    await pg.click("#lg-crear-ok");
    await expect(dialog).toContainText("No free trial available");
    await dialog.getByRole("button", { name: "Not now" }).click();
    await expect(pg.locator("#lg-empresa")).toHaveValue("Mi Empresa SA");
    assert.equal(created().length, 0, "Not now on the create-a-company screen stays on the same form");
    await pg.click("#lg-crear-ok");
    await dialog.getByRole("button", { name: "Create anyway" }).click();
    await pg.waitForSelector("body.listo");
    assert.equal(created().length, 1);
    assert.equal(created()[0][2].p_nombre, "Mi Empresa SA");
    step(
      `Sin prueba (${reason}): el alta pregunta ANTES; "Not now" no crea nada y deja el nombre; "Create anyway" crea`
    );
    errors.push(...errs);
    await ctx.close();
  }

  {
    // the sign-up path with "Create anyway" straight from the first dialog, and a trial available = no dialog at all
    const f3 = new FakeServer({}, {});
    f3.sinPrueba = "cuenta";
    const { ctx, pg, errores: errs } = await newSession(nav, f3, "window.LP_IDIOMA_INICIAL = 'en';");
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await pg.fill("#lg-empresa", "Otra SA");
    await pg.fill("#lg-correo", "otra@x.com");
    await pg.fill("#lg-clave", "clave1234");
    await pg.click("#lg-crear-ok");
    await pg.locator('[role="dialog"]').getByRole("button", { name: "Create anyway" }).click();
    await pg.waitForSelector("body.listo");
    assert.equal(f3.llamadas.filter((c) => c[1].endsWith("routero_crear_empresa")).length, 1);
    step("Sign-up + Create anyway from the first dialog: creates the company");
    errors.push(...errs);
    await ctx.close();

    const f4 = new FakeServer({}, {});
    const { ctx: ctx4, pg: pg4, errores: errs4 } = await newSession(nav, f4, "window.LP_IDIOMA_INICIAL = 'en';");
    await pg4.goto(url + "?crear=1");
    await pg4.waitForSelector("#lg-crear-ok");
    await pg4.fill("#lg-empresa", "Con Prueba SA");
    await pg4.fill("#lg-correo", "conprueba@x.com");
    await pg4.fill("#lg-clave", "clave1234");
    await pg4.click("#lg-crear-ok");
    await pg4.waitForSelector("body.listo");
    assert.equal(await pg4.locator('[role="dialog"]').count(), 0);
    step("With a trial available no dialog appears");
    errors.push(...errs4);
    await ctx4.close();
  }

  {
    /* The bare app address without a session goes to the website (tester, Dec 16). The built app is served at
       https://app.routerodispatch.com from the same folder; the website is a stand-in page. */
    const folder = path.dirname(new URL(url).pathname);
    const TYPES: Record<string, string> = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
    };
    const publishApp = async (ctx: BrowserContext) => {
      await ctx.route(/^https:\/\/app\.routerodispatch\.com\//, async (route, req) => {
        const routePath = new URL(req.url()).pathname;
        const f = path.join(folder, routePath === "/" ? path.basename(new URL(url).pathname) : routePath);
        if (!f.startsWith(folder) || !fs.existsSync(f) || !fs.statSync(f).isFile())
          return route.fulfill({ status: 404, body: "" });
        await route.fulfill({
          body: fs.readFileSync(f),
          contentType: TYPES[path.extname(f)] || "application/octet-stream",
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
      const { ctx, pg, errores: errs } = await newSession(nav, fake);
      await publishApp(ctx);
      await pg.goto("https://app.routerodispatch.com/");
      await pg.waitForURL("https://routerodispatch.com/");
      await expect(pg.locator("h1")).toHaveText("Routero website");
      step(
        "app.routerodispatch.com with no session and nothing in the address: goes to Routero's website (routerodispatch.com)"
      );
      errors.push(...errs);
      await ctx.close();
    }
    for (const suffix of ["?entrar=1", "#/ventas"]) {
      const { ctx, pg, errores: errs } = await newSession(nav, fake);
      await publishApp(ctx);
      await pg.goto("https://app.routerodispatch.com/" + suffix);
      await pg.waitForSelector("#lg-correo");
      assert.ok(pg.url().startsWith("https://app.routerodispatch.com/"), pg.url());
      if (suffix === "?entrar=1") assert.equal(pg.url(), "https://app.routerodispatch.com/");
      step(
        `app.routerodispatch.com/${suffix}: abre Iniciar sesión${suffix === "?entrar=1" ? " y el parámetro se quita" : ""}`
      );
      errors.push(...errs);
      await ctx.close();
    }
    {
      const { ctx, pg, errores: errs } = await newSession(nav, fake);
      await publishApp(ctx);
      await pg.goto("https://app.routerodispatch.com/?entrar=1");
      await pg.fill("#lg-correo", "dueno@x.com");
      await pg.fill("#lg-clave", "clave1234");
      await pg.click("#lg-entrar");
      await pg.waitForSelector("body.listo");
      await pg.goto("https://app.routerodispatch.com/");
      await pg.waitForSelector("body.listo");
      assert.ok(pg.url().startsWith("https://app.routerodispatch.com/"), pg.url());
      step("With the session started, the bare address enters the app (doesn't go to the website)");
      errors.push(...errs);
      await ctx.close();
    }
  }

  assert.ok(!fake.externas.length, JSON.stringify(fake.externas.slice(0, 5)));
  step("0 peticiones fuera del servidor falso");
  assert.ok(!errors.length, JSON.stringify(errors.slice(0, 5)));
  step("0 errores de consola");
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(APP_ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== login ?crear=1: ${routes[c]} ==`);
      try {
        await run("file://" + routes[c], nav);
        console.log("  OK");
      } catch (e) {
        failures += 1;
        console.log(`  FAIL: ${e instanceof Error ? e.message : String(e)}`);
        console.error(e);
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
