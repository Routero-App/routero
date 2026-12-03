/*
  pruebas/e2e_login_crear.mts — link from the sales site: ?crear=1 (or #crear) opens the "Crear cuenta" tab directly.
  Simulated Supabase (the same fake server as e2e_login.mts): the real one is never touched.
  Cases: no parameter → Iniciar sesión · ?crear=1 → Crear cuenta and the parameter is removed from the address (other parameters are kept) ·
  #crear → Crear cuenta · an invitation has priority · with a session started it does not open the sign-up · 0 console errors · 0 external requests.
  Usage: node pruebas/e2e_login_crear.mts [index|dist]
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright";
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
    const { ctx, pg, errores: errs } = await abrir("?crear=1#/invitacion/ABCD1234EFGH5678");
    await pg.waitForSelector("#lg-codigo");
    assert.ok(
      (await pg.inputValue("#lg-codigo")) === "ABCD1234EFGH5678" && (await pg.locator("#lg-crear-ok").count()) === 0
    );
    paso("Un enlace de invitación tiene prioridad sobre ?crear=1");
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
