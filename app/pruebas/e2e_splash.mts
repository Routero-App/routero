/*
  pruebas/e2e_splash.mts — Animated start-up screen of Routero (Playwright + Chrome).
  Usage: node pruebas/e2e_splash.mts [index|dist]
  Checks that the splash: appears immediately, lasts at least as long as the animation, goes away by itself,
  does not stay on top of the app or the login, goes away at once if there is a start-up error, respects
  prefers-reduced-motion and can be switched off with window.LP_SIN_SPLASH. Takes screenshots mid-animation.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import { IDIOMA_ES } from "./idioma_es.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the invented catalog as fixture (pruebas/datos-prueba/)
import * as L from "./e2e_login.mts";

const ROOT = path.resolve(import.meta.dirname, "..");
const CAP = path.join(ROOT, "pruebas", "capturas");
const REC = "/home/claude/recursos";
fs.mkdirSync(CAP, { recursive: true });

const now = (): number => Date.now() / 1000;

// (the splash has pointer-events:none, so elementFromPoint ignores it: we check that it exists and covers the whole window)
const SPLASH_IS_CENTER = () => {
  var e = document.getElementById("splash");
  if (!e) return false;
  var r = e.getBoundingClientRect(),
    c = getComputedStyle(e);
  return (
    r.width >= innerWidth && r.height >= innerHeight && +c.zIndex > 3000 && c.visibility !== "hidden" && +c.opacity > 0
  );
};
const LOGIN_IS_CENTER = () => {
  var e = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  return !!(e && e.closest("#login"));
};

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string): void => {
    n++;
    console.log("  " + String(n).padStart(2) + ". " + t);
  };
  const errors: string[] = [];

  const page = async (
    view: [number, number] = [1194, 834],
    init = "window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;",
    k: { reducedMotion?: "reduce" } = {}
  ): Promise<{ ctx: BrowserContext; pg: Page }> => {
    const ctx = await nav.newContext({ viewport: { width: view[0], height: view[1] }, ...k });
    await ctx.addInitScript(SEMILLA_REAL + IDIOMA_ES + "window.LP_SIN_LEGAL = true;" + init);
    await rutasFotos(ctx);
    const pg = await ctx.newPage();
    pg.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") errors.push(m.text());
    });
    pg.on("pageerror", (e) => errors.push(e.message));
    return { ctx, pg };
  };

  // 1) appears immediately, lasts as long as the animation, goes away by itself and does not cover the app
  let { ctx, pg } = await page();
  let t0 = now();
  await pg.goto(url, { waitUntil: "commit" });
  await pg.waitForSelector("#splash", { state: "attached", timeout: 3000 });
  assert.ok(await pg.evaluate(SPLASH_IS_CENTER), "el splash debe estar encima al cargar");
  assert.equal(await pg.evaluate(() => getComputedStyle(document.getElementById("splash")!).position), "fixed");
  assert.ok(
    (await pg.locator("#splash svg.sp-logo").count()) === 1 &&
      (await pg.locator("#splash .sp-nombre").innerText()) === "Routero"
  );
  step("El splash está en el HTML inicial (logo + 'Routero') y cubre la pantalla");
  await pg.waitForSelector("body.listo", { timeout: 15000 });
  const tReady = now() - t0;
  await pg.waitForSelector("#splash", { state: "detached", timeout: 8000 });
  const tEnd = now() - t0;
  assert.ok(tEnd >= 1.4, `debe durar al menos la animación (${tEnd.toFixed(2)} s)`);
  assert.ok(tEnd <= 3.0, `no debe tardar de más (${tEnd.toFixed(2)} s)`);
  assert.ok(!(await pg.evaluate(SPLASH_IS_CENTER)));
  step(`Desaparece solo con la app lista (listo a ${tReady.toFixed(2)} s, splash fuera a ${tEnd.toFixed(2)} s)`);
  await expect(pg.locator("#nav-lateral .nav-item").first()).toBeVisible();
  await pg.locator("#nav-lateral .nav-item").nth(1).click();
  await pg.waitForTimeout(200);
  assert.equal(await pg.locator("#splash").count(), 0);
  step("La app responde y el splash no vuelve al cambiar de pantalla");
  await pg.reload();
  await pg.waitForSelector("#splash", { state: "attached" });
  await pg.waitForSelector("#splash", { state: "detached", timeout: 8000 });
  step("En cada arranque en frío (recarga) vuelve a salir");
  await ctx.close();

  // 2) screenshots mid-animation
  for (const [label, view] of [
    ["ipad-horizontal", [1024, 768]],
    ["ipad-vertical", [768, 1024]],
    ["celular", [390, 844]],
  ] as [string, [number, number]][]) {
    ({ ctx, pg } = await page(view));
    await pg.goto(url, { waitUntil: "commit" });
    await pg.waitForSelector("#splash", { state: "attached" });
    await pg.waitForTimeout(800);
    assert.equal(await pg.locator("#splash").count(), 1);
    if (fs.existsSync(REC) && fs.statSync(REC).isDirectory())
      await pg.screenshot({ path: path.join(REC, `splash-${label}.png`) });
    await pg.screenshot({ path: path.join(CAP, `${name}-splash-${label}.png`) });
    await ctx.close();
  }
  step("Capturas del splash (iPad horizontal y vertical, celular) a ~0.8 s");

  // 3) start-up error: it leaves at once so as not to cover it
  ({ ctx, pg } = await page(
    undefined,
    "window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;"
  ));
  await pg.goto(url, { waitUntil: "commit" });
  await pg.waitForSelector("#splash", { state: "attached" });
  await pg.evaluate(() => document.body.classList.add("error-arranque"));
  await pg.waitForSelector("#splash", { state: "detached", timeout: 1500 });
  step("Con error de arranque (body.error-arranque) se quita al instante");
  await ctx.close();

  // 4) reduced motion
  ({ ctx, pg } = await page(undefined, undefined, { reducedMotion: "reduce" }));
  t0 = now();
  await pg.goto(url, { waitUntil: "commit" });
  await pg.waitForSelector("#splash", { state: "attached" });
  assert.equal(await pg.evaluate(() => getComputedStyle(document.querySelector(".sp-logo")!).animationName), "none");
  assert.equal(await pg.evaluate(() => getComputedStyle(document.querySelector(".sp-c")!).animationName), "none");
  await pg.waitForSelector("#splash", { state: "detached", timeout: 5000 });
  assert.ok(now() - t0 < 1.4);
  step("prefers-reduced-motion: sin movimiento y se va rápido");
  await ctx.close();

  // 5) LP_SIN_SPLASH
  ({ ctx, pg } = await page(
    undefined,
    "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;"
  ));
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  assert.equal(await pg.locator("#splash").count(), 0);
  step("window.LP_SIN_SPLASH lo quita (para las otras pruebas)");
  await ctx.close();

  // 6) Routero mode with sign-in: splash → login, without staying on top
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const fake = new L.Falso(
    { "dueno@x.com": { clave: "clave1234", nombre: "Dora" } },
    { "dueno@x.com": [{ ...M1, rol: "dueno" }] }
  );
  const newOne = await L.nuevo(nav, fake, "window.LP_SIN_SPLASH = false;");
  ctx = newOne.ctx;
  pg = newOne.pg;
  t0 = now();
  await pg.goto(url, { waitUntil: "commit" });
  await pg.waitForSelector("#splash", { state: "attached" });
  await pg.waitForSelector("#lg-correo", { state: "attached", timeout: 10000 });
  await pg.waitForSelector("#splash", { state: "detached", timeout: 8000 });
  assert.ok(now() - t0 >= 1.4);
  assert.ok(await pg.evaluate(LOGIN_IS_CENTER), "el login debe quedar visible, sin splash encima");
  assert.ok(await pg.evaluate(() => !document.body.classList.contains("listo")));
  await pg.screenshot({ path: path.join(CAP, `${name}-splash-a-login.png`) });
  await pg.fill("#lg-correo", "dueno@x.com");
  await pg.fill("#lg-clave", "clave1234");
  await pg.click("#lg-entrar");
  await pg.waitForSelector("body.listo", { timeout: 10000 });
  assert.ok((await pg.locator("#splash").count()) === 0 && !(await pg.evaluate(SPLASH_IS_CENTER)));
  step("Con inicio de sesión: splash → login (visible, sin splash encima) → app");
  await ctx.close();

  if (errors.length)
    throw new assert.AssertionError({ message: "errores de consola: " + JSON.stringify(errors.slice(0, 5)) });
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: rutaIndex(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== splash: ${routes[c]} ==`);
      try {
        await run(c, "file://" + routes[c], nav);
        console.log("  OK");
      } catch (e) {
        failures++;
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!failures ? "TODO EN VERDE" : `${failures} con fallas`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
