/*
 * pruebas/e2e_accesibilidad.mts — Routero accessibility (Playwright + Chrome + axe-core).
 * Usage: node pruebas/e2e_accesibilidad.mts [index|dist]        (report without failing: A11Y_INFORME=1 node ...)
 *
 * What it checks
 *   1. axe-core (pruebas/vendor/axe.min.js, npm copy: needs no internet) on login, home, point of sale, catalog,
 *      a dialog, the accessibility screen and Settings, in normal and high-contrast mode: 0 serious or critical violations.
 *   2. With text at 150 % there is no horizontal scroll at 390 px (phone) or 1024 px (iPad), on every screen.
 *   3. "Reduce motion" (switch or device preference) removes the splash animation and the transitions.
 *   4. Large buttons: every visible control measures at least 48 x 48 px.
 *   5. States with a symbol and colors for color blindness.
 *   6. Dialogs: focus stays inside, Tab wraps around, Escape closes and focus returns to where it was.
 *   7. "Skip to content" link, up-to-date <html lang>, aria-live regions, settings that are remembered and do not flicker on startup.
 * Supabase is always the simulated one from e2e_login: a real one is never touched.
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";
import { Falso as FalsoCuenta } from "./e2e_eliminar_cuenta.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the invented catalog as fixture (pruebas/datos-prueba/)

declare const LP: any; // page global of the app
declare const axe: any; // injected axe-core

const RAIZ = L.RAIZ;
const CAP = L.CAP;
fs.mkdirSync(CAP, { recursive: true });
const AXE = path.join(RAIZ, "pruebas", "vendor", "axe.min.js");
const INFORME = Boolean(process.env.A11Y_INFORME);
const ETIQUETAS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
const GRAVES = ["serious", "critical"];
const RUTAS = [
  "inicio",
  "pos",
  "ventas",
  "clientes",
  "clientes/nuevo",
  "catalogo",
  "inventario",
  "entregas",
  "pagos",
  "config",
];
const INIT =
  "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true; window.LP_SIN_LEGAL = true;";

type Ajustes = Record<string, boolean | number> | null;
type Vista = [number, number];

// pre-sets the sign-in-screen settings of this tab (sessionStorage, as the app keeps them before a session) ONLY if the tab has none
// yet, so a reload keeps what the person changed
function iniAjustes(a: Ajustes): string {
  return a
    ? "if (!sessionStorage.getItem('routero:anon:a11y')) sessionStorage.setItem('routero:anon:a11y', " +
        JSON.stringify(JSON.stringify(a)) +
        ");"
    : "";
}

interface Violacion {
  id: string;
  impacto: string;
  nodos: number;
  ejemplos: string[];
}

async function axeCorrer(pg: Page): Promise<Violacion[]> {
  // let entry transitions finish first: axe reads the colors as painted, and a dialog still fading in reads as no contrast.
  // Scroll-linked animations (the .pestanas edge fade) follow the scroll position and never finish, so they are not awaited.
  await pg.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.timeline === document.timeline)
        .map((a) => a.finished.catch(() => undefined))
    )
  );
  await pg.evaluate(fs.readFileSync(AXE, "utf-8"));
  return pg.evaluate(async (tags) => {
    const r = await axe.run(document, { preload: false, runOnly: { type: "tag", values: tags } });
    return r.violations.map((v: any) => ({
      id: v.id,
      impacto: v.impact,
      nodos: v.nodes.length,
      ejemplos: v.nodes
        .slice(0, 3)
        .map(
          (n: any) =>
            n.target.join(" ") + " :: " + ((n.any[0] || n.all[0] || n.none[0] || {}).message || "").slice(0, 110)
        ),
    }));
  }, ETIQUETAS);
}

/** '0.3s, 1e-06s' → the largest, in seconds (to compare transition/animation durations). */
function segundos(css: string): number {
  return Math.max(
    ...css.split(",").map((p) => {
      const t = p.trim();
      return t.endsWith("ms") ? parseFloat(t.slice(0, -2)) / 1000 : parseFloat(t.replace(/s+$/, ""));
    })
  );
}

const RESUMEN = new Map<string, [string, string, number, number, number, number]>(); // (screen, mode) -> (serious, others) for the final report

async function auditar(pg: Page, pantalla: string, modo: string): Promise<void> {
  const v = await axeCorrer(pg);
  const graves = v.filter((x) => GRAVES.includes(x.impacto));
  const otras = v.filter((x) => !GRAVES.includes(x.impacto));
  const suma = (l: Violacion[]) => l.reduce((a, x) => a + x.nodos, 0);
  RESUMEN.set(JSON.stringify([pantalla, modo]), [
    pantalla,
    modo,
    suma(graves),
    graves.length,
    suma(otras),
    otras.length,
  ]);
  for (const x of v) {
    if (INFORME || GRAVES.includes(x.impacto)) {
      console.log(`      ${x.impacto} ${x.id} (${x.nodos}) ${JSON.stringify(x.ejemplos.slice(0, 2))}`);
    }
  }
  if (graves.length && !INFORME) {
    throw new assert.AssertionError({
      message: `axe: ${graves.length} regla(s) serias/críticas en ${pantalla} [${modo}]: ${graves.map((x) => x.id).join(", ")}`,
    });
  }
}

const DESBORDE = () => {
  const W = document.documentElement.clientWidth,
    S = document.documentElement.scrollWidth,
    fuera: string[] = [];
  document.querySelectorAll("body *").forEach((e) => {
    const r = e.getBoundingClientRect();
    if (!r.width || r.right <= W + 1) return;
    for (let a: Element | null = e; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a);
      if (
        /(auto|scroll|hidden|clip)/.test(o.overflowX) ||
        o.display === "none" ||
        (a.hasAttribute("inert") && a.id === "app" && false)
      )
        return;
    }
    if (e.closest(".a11y-saltar, .a11y-solo-lector, #splash")) return;
    fuera.push(e.tagName.toLowerCase() + "." + String(e.className).slice(0, 40) + " → " + Math.round(r.right));
  });
  return { W, S, fuera: fuera.slice(0, 6) };
};

// content that spills out of its card (outside any scrolling box), e.g. a badge that a same-named layout class stretched
const FUERA_DE_TARJETA = () => {
  const fuera: string[] = [];
  document.querySelectorAll(".tarjeta").forEach((t) => {
    const R = t.getBoundingClientRect();
    if (!R.width) return;
    t.querySelectorAll("*").forEach((e) => {
      const r = e.getBoundingClientRect();
      // the box, or its text when the box was squeezed narrower than the text (white-space: nowrap)
      const derecha = r.left + Math.max(r.width, getComputedStyle(e).overflowX === "visible" ? e.scrollWidth : 0);
      if (!r.width || derecha <= R.right + 1) return;
      for (let a: Element | null = e.parentElement; a && a !== t; a = a.parentElement)
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(a).overflowX)) return;
      fuera.push(
        e.tagName.toLowerCase() + "." + String(e.className).slice(0, 40) + " +" + Math.round(derecha - R.right) + "px"
      );
    });
  });
  return fuera.slice(0, 6);
};

const MIDE = () => {
  const mal: string[] = [];
  const sel =
    'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex="-1"])';
  document.querySelectorAll("#app " + sel + ", #capa-modales " + sel + ", .login " + sel).forEach((e) => {
    let o: Element = e;
    if (e.matches("input[type=checkbox], input[type=radio]") && e.closest("label")) o = e.closest("label")!;
    const r = o.getBoundingClientRect();
    const cs = getComputedStyle(o);
    if (
      !r.width ||
      !r.height ||
      cs.visibility === "hidden" ||
      cs.display === "none" ||
      o.closest(".oculto, [hidden], .barra-inferior[aria-hidden]")
    )
      return;
    if (e.closest(".barra") && r.right <= 0) return; // closed drawer (off screen)
    if (r.left < -100) return;
    if (r.width < 47.5 || r.height < 47.5)
      mal.push(
        (e.id ? "#" + e.id : e.tagName.toLowerCase() + "." + String(e.className).trim().split(/\s+/).join(".")) +
          " " +
          Math.round(r.width) +
          "×" +
          Math.round(r.height)
      );
  });
  return mal.slice(0, 12);
};

const ANIM = () => [
  getComputedStyle(document.querySelector(".sp-logo")!).animationName,
  getComputedStyle(document.querySelector(".sp-c")!).animationName,
  getComputedStyle(document.querySelector(".sp-nombre")!).animationName,
];

const SIMB = () =>
  [
    ...document.querySelectorAll("#prueba-estados .insignia, #prueba-estados .semaforo, #prueba-estados .aviso-caja"),
  ].map((e) => getComputedStyle(e, "::before").content);

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const errores: string[] = [];

  function paso(t: string): void {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  }

  async function pagina(
    vista: Vista = [1194, 834],
    ajustes: Ajustes = null,
    init = INIT,
    k: { reducedMotion?: "reduce" } = {}
  ): Promise<{ ctx: BrowserContext; pg: Page }> {
    const ctx = await nav.newContext({ viewport: { width: vista[0], height: vista[1] }, ...k });
    await ctx.addInitScript(SEMILLA_REAL + init + iniAjustes(ajustes));
    await rutasFotos(ctx);
    const pg = await ctx.newPage();
    pg.on("console", (m) => {
      if (m.type() === "error" || m.type() === "warning") errores.push(m.text());
    });
    pg.on("pageerror", (e) => errores.push(String(e)));
    return { ctx, pg };
  }

  async function abrirApp(
    vista: Vista = [1194, 834],
    ajustes: Ajustes = null
  ): Promise<{ ctx: BrowserContext; pg: Page }> {
    const { ctx, pg } = await pagina(vista, ajustes);
    await pg.goto(url);
    await pg.waitForSelector("body.listo");
    return { ctx, pg };
  }

  async function ir(pg: Page, ruta: string): Promise<void> {
    await pg.evaluate((r) => {
      location.hash = "#/" + r;
    }, ruta);
    await pg.waitForTimeout(350);
  }

  async function conTicket(pg: Page): Promise<void> {
    await ir(pg, "pos");
    await pg.locator("button.renglon-var").first().click();
    await pg.waitForSelector("#sv-agregar");
    await pg.click("#sv-agregar");
    await pg.waitForSelector(".lineas-ticket .lt-fila:not(.lt-cab)", { state: "attached", timeout: 5000 });
  }

  async function loginFalso(
    ajustes: Ajustes = null,
    vista: Vista = [1194, 834]
  ): Promise<{ ctx: BrowserContext; pg: Page }> {
    const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
    const falso = new L.Falso(
      { "dueno@x.com": { clave: "clave1234", nombre: "Dora" } },
      { "dueno@x.com": [{ ...M1, rol: "dueno" }] }
    );
    const { ctx, pg } = await L.nuevo(nav, falso, iniAjustes(ajustes));
    await pg.setViewportSize({ width: vista[0], height: vista[1] });
    pg.on("console", (m) => {
      if ((m.type() === "error" || m.type() === "warning") && !m.text().includes("Failed to load resource"))
        errores.push(m.text());
    });
    await pg.goto(url);
    await pg.waitForSelector("#lg-correo");
    return { ctx, pg };
  }

  // ---------------------------------------------------------------- 1) axe, normal and high contrast
  for (const [modo, ajustes] of [
    ["normal", null],
    ["contraste alto", { contraste: true }],
  ] as [string, Ajustes][]) {
    let { ctx, pg } = await loginFalso(ajustes);
    await auditar(pg, "login", modo);
    await ctx.close();
    ({ ctx, pg } = await abrirApp(undefined, ajustes));
    for (const [ruta, etiqueta] of [
      ["inicio", "inicio"],
      ["pos", "punto de venta"],
      ["catalogo", "catálogo"],
      ["config", "configuración"],
    ]) {
      await ir(pg, ruta);
      await auditar(pg, etiqueta, modo);
    }
    await conTicket(pg);
    // the POS right column scrolls and the COBRAR button is fixed: it is checked at the end of the tour, when it covers nothing
    await pg.evaluate(() => {
      const c = document.querySelector(".pos-derecha");
      if (c) c.scrollTop = c.scrollHeight;
      window.scrollTo(0, document.body.scrollHeight);
    });
    await pg.waitForTimeout(250);
    await auditar(pg, "punto de venta con un ticket", modo);
    await ir(pg, "inicio");
    await pg.click("#vendedor-actual");
    await pg.waitForSelector(".modal");
    await auditar(pg, "diálogo", modo);
    await pg.locator(".modal .modal-pie button", { hasText: await pg.evaluate(() => LP.a11y.t("a11y.title")) }).click();
    await pg.waitForSelector(".a11y-panel");
    await auditar(pg, "accesibilidad (ventana)", modo);
    await pg.keyboard.press("Escape");
    await pg.waitForSelector(".modal", { state: "detached" });
    await ir(pg, "config/accesibilidad");
    await pg.waitForSelector("#sec-accesibilidad .a11y-panel");
    await auditar(pg, "accesibilidad (configuración)", modo);
    for (const ruta of ["ventas", "clientes", "clientes/nuevo", "inventario", "entregas", "pagos"]) {
      await ir(pg, ruta);
      await auditar(pg, ruta, modo);
    }
    await ctx.close();
    // Settings → My account and the delete account / company dialog (owner session with simulated Supabase)
    ({ ctx, pg } = await L.nuevo(nav, new FalsoCuenta("dueno"), iniAjustes(ajustes)));
    await L.entrar(pg, url, "persona@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/cuenta";
    });
    await pg.waitForSelector("#cu-borrar");
    await pg.waitForTimeout(300);
    await auditar(pg, "mi cuenta", modo);
    await pg.click("#cu-borrar");
    await pg.waitForSelector("#cu-frase");
    await pg.waitForTimeout(300);
    await auditar(pg, "diálogo eliminar cuenta", modo);
    await pg.keyboard.press("Escape");
    await pg.waitForSelector(".modal", { state: "detached" });
    await pg.click("#cu-empresa");
    await pg.waitForSelector("#cu-frase");
    await pg.waitForTimeout(300);
    await auditar(pg, "diálogo eliminar empresa", modo);
    await ctx.close();
    paso(
      `axe (${modo}): login, inicio, punto de venta (vacío y con ticket), catálogo, diálogo, accesibilidad, configuración y el resto de pantallas y mi cuenta con sus diálogos de eliminar: sin violaciones serias o críticas`
    );
  }
  {
    const { ctx, pg } = await abrirApp([1194, 834], {
      contraste: true,
      estados: true,
      negrita: true,
      espaciado: true,
      fuente: true,
      toques: true,
      texto: 130,
    });
    for (const ruta of ["inicio", "pos", "catalogo", "config"]) {
      await ir(pg, ruta);
      await auditar(pg, ruta, "todo encendido");
    }
    await ctx.close();
    paso(
      "axe con TODAS las ayudas encendidas (contraste alto + 130 % + estados + botones grandes…): sin violaciones serias"
    );
  }
  {
    const { ctx, pg } = await abrirApp([1194, 834], { contraste: true });
    await pg.evaluate(() => {
      document.documentElement.setAttribute("data-tema", "oscuro");
    });
    for (const ruta of ["inicio", "pos", "config"]) {
      await ir(pg, ruta);
      await auditar(pg, ruta, "contraste alto oscuro");
    }
    await ctx.close();
    paso("axe en contraste alto con tema oscuro de la empresa");
  }

  // ---------------------------------------------------------------- 2) text at 150 % without horizontal scroll
  for (const [etiqueta, vista] of [
    ["teléfono 390", [390, 844]],
    ["iPad 1024", [1024, 768]],
  ] as [string, Vista][]) {
    let { ctx, pg } = await abrirApp(vista, { texto: 150 });
    assert.ok((await pg.evaluate(() => getComputedStyle(document.documentElement).fontSize)) === "24px");
    for (const ruta of RUTAS) {
      await ir(pg, ruta);
      const d = await pg.evaluate(DESBORDE);
      assert.ok(
        d.S <= d.W + 1,
        `desborde horizontal en ${ruta} con 150% (${etiqueta}): scrollWidth ${d.S} > ${d.W}; ${JSON.stringify(d.fuera)}`
      );
    }
    await conTicket(pg);
    let d = await pg.evaluate(DESBORDE);
    assert.ok(d.S <= d.W + 1, `desborde en el POS con ticket (${etiqueta}): ${JSON.stringify(d)}`);
    await pg.screenshot({ path: path.join(CAP, `${nombre}-a11y-150-pos-${vista[0]}.png`) });
    // the POS collapses the side menu into the drawer: its own button (wide screens) or the bottom bar's "More" (narrow ones)
    if (await pg.locator("#vendedor-actual").isVisible()) await pg.click("#vendedor-actual");
    else if (await pg.locator("#btn-mas-menu").isVisible()) await pg.click("#btn-mas-menu");
    else await pg.click("#btn-menu-pos");
    await pg.waitForTimeout(300);
    d = await pg.evaluate(DESBORDE);
    assert.ok(d.S <= d.W + 1, `desborde con diálogo o cajón (${etiqueta}): ${JSON.stringify(d)}`);
    await pg.keyboard.press("Escape");
    await ir(pg, "config/accesibilidad");
    d = await pg.evaluate(DESBORDE);
    assert.ok(d.S <= d.W + 1, `desborde en accesibilidad: ${JSON.stringify(d)}`);
    await pg.screenshot({ path: path.join(CAP, `${nombre}-a11y-150-config-${vista[0]}.png`) });
    await ctx.close();
    ({ ctx, pg } = await loginFalso({ texto: 150 }, vista));
    d = await pg.evaluate(DESBORDE);
    assert.ok(d.S <= d.W + 1, `desborde en el login (${etiqueta}): ${JSON.stringify(d)}`);
    await pg.screenshot({ path: path.join(CAP, `${nombre}-a11y-150-login-${vista[0]}.png`) });
    await ctx.close();
  }
  paso(
    `Texto al 150 %: sin desplazamiento horizontal en ${RUTAS.length} pantallas, el POS con ticket, un diálogo y el login, a 390 px y a 1024 px`
  );
  // normal text, phone / iPad / desktop: nothing spills out of a card
  for (const vista of [
    [390, 844],
    [1024, 768],
    [1280, 800],
  ] as Vista[]) {
    const { ctx, pg } = await abrirApp(vista);
    for (const ruta of RUTAS) {
      await ir(pg, ruta);
      const f = await pg.evaluate(FUERA_DE_TARJETA);
      assert.deepEqual(f, [], `content out of its card in ${ruta} at ${vista[0]} px: ${JSON.stringify(f)}`);
    }
    await ctx.close();
  }
  paso(`Nothing spills out of its card in ${RUTAS.length} screens at 390, 1024 and 1280 px`);
  // the four steps really grow the text (rem)
  {
    const { ctx, pg } = await abrirApp([390, 844]);
    const tam: [string, string, number][] = [];
    for (const v of [100, 115, 130, 150]) {
      await pg.evaluate((v) => LP.a11y.poner({ texto: v }), v);
      tam.push(
        await pg.evaluate(
          () =>
            [
              getComputedStyle(document.documentElement).fontSize,
              getComputedStyle(document.querySelector(".contenido")!).fontSize,
              parseFloat(getComputedStyle(document.querySelector("#titulo")!).fontSize),
            ] as [string, string, number]
        )
      );
    }
    assert.deepEqual(
      tam.map((t) => t[0]),
      ["16px", "18.4px", "20.8px", "24px"],
      JSON.stringify(tam)
    );
    assert.ok(tam[3][1] === "22.5px" && tam[3][2] > tam[0][2] * 1.4, JSON.stringify(tam));
    await ctx.close();
    paso("Los 4 tamaños (100/115/130/150 %) escalan todo el texto con rem: 16, 18.4, 20.8 y 24 px de base");
  }

  // ---------------------------------------------------------------- 3) reduce motion
  const INIT_MOV =
    "window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LEGAL = true;";
  {
    const { ctx, pg } = await pagina(undefined, null, INIT_MOV);
    await pg.goto(url, { waitUntil: "commit" });
    await pg.waitForSelector("#splash", { state: "attached" });
    assert.ok(
      (await pg.evaluate(ANIM)).every((a) => a !== "none"),
      "por defecto el splash sí se anima"
    );
    await ctx.close();
  }
  {
    let { ctx, pg } = await pagina(undefined, { movimiento: true }, INIT_MOV);
    const t0 = Date.now();
    await pg.goto(url, { waitUntil: "commit" });
    await pg.waitForSelector("#splash", { state: "attached" });
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-a11y-movimiento")), "1");
    assert.deepEqual(await pg.evaluate(ANIM), ["none", "none", "none"], JSON.stringify(await pg.evaluate(ANIM)));
    await pg.waitForSelector("#splash", { state: "detached", timeout: 5000 });
    assert.ok((Date.now() - t0) / 1000 < 1.4, "con movimiento reducido el splash se va rápido");
    await pg.waitForSelector("body.listo");
    paso("Interruptor 'Reducir movimiento': el splash no se anima (animation: none) y se va en menos de 1.4 s");
    const mov = await pg.evaluate(() => {
      const d: string[] = [];
      for (const s of [".btn", ".barra", ".nav-item", ".toast"]) {
        const e = document.querySelector(s);
        if (e) d.push(getComputedStyle(e).transitionDuration);
      }
      return d;
    });
    assert.ok(
      mov.every((x) => segundos(x) < 0.01),
      JSON.stringify(mov)
    );
    await pg.evaluate(() => LP.ui.toast("prueba"));
    assert.ok(
      await pg.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".toast")!).animationDuration) < 0.01)
    );
    await ctx.close();
    ({ ctx, pg } = await pagina(undefined, null, INIT_MOV, { reducedMotion: "reduce" }));
    await pg.goto(url, { waitUntil: "commit" });
    await pg.waitForSelector("#splash", { state: "attached" });
    assert.deepEqual(await pg.evaluate(ANIM), ["none", "none", "none"]);
    await pg.waitForSelector("body.listo");
    assert.equal(await pg.evaluate(() => LP.a11y.movimientoReducido()), true);
    assert.equal(await pg.evaluate(() => LP.a11y.actual().movimiento), false);
    await ctx.close();
    paso(
      "La preferencia del dispositivo (prefers-reduced-motion) también apaga animaciones y transiciones, sin tocar el interruptor"
    );
  }

  // ---------------------------------------------------------------- 4) large buttons
  for (const [etiqueta, vista] of [
    ["teléfono", [390, 844]],
    ["iPad", [1194, 834]],
  ] as [string, Vista][]) {
    const { ctx, pg } = await abrirApp(vista, { toques: true });
    for (const ruta of [
      "inicio",
      "pos",
      "ventas",
      "clientes",
      "clientes/nuevo",
      "catalogo",
      "inventario",
      "entregas",
      "pagos",
      "config",
    ]) {
      await ir(pg, ruta);
      const mal = await pg.evaluate(MIDE);
      assert.ok(!mal.length, `controles menores de 48×48 en ${ruta} (${etiqueta}): ${JSON.stringify(mal)}`);
    }
    await conTicket(pg);
    const mal = await pg.evaluate(MIDE);
    assert.ok(!mal.length, `POS con ticket (${etiqueta}): ${JSON.stringify(mal)}`);
    await ctx.close();
  }
  {
    let { ctx, pg } = await abrirApp([1194, 834], { toques: true });
    await ir(pg, "pos");
    await pg.locator("button.renglon-var").first().click();
    await pg.waitForSelector("#sv-agregar");
    let mal = await pg.evaluate(MIDE);
    assert.ok(!mal.length, `selector de cantidad: ${JSON.stringify(mal)}`);
    await ctx.close();
    ({ ctx, pg } = await loginFalso({ toques: true }));
    mal = await pg.evaluate(MIDE);
    assert.ok(!mal.length, `login: ${JSON.stringify(mal)}`);
    await ctx.close();
  }
  paso(
    "Botones grandes: todo control visible mide ≥ 48×48 px en 10 pantallas, el POS con ticket, el selector de cantidad y el login (teléfono e iPad)"
  );

  // ---------------------------------------------------------------- 5) states that do not depend on color
  {
    const { ctx, pg } = await abrirApp();
    await ir(pg, "pagos");
    await pg.evaluate(() => {
      const c = document.createElement("div");
      c.id = "prueba-estados";
      c.className = "contenido";
      c.innerHTML =
        ["Pagado ok", "Parcial aviso", "Pendiente peligro", "Nuevo info", "Otro neutro"]
          .map((s) => {
            const p = s.split(" ");
            return LP.ui.insignia(p[0], p[1]);
          })
          .join("") +
        '<span class="semaforo verde">A</span><span class="semaforo ambar">B</span><span class="semaforo rojo">C</span><div class="aviso-caja peligro"><span>x</span></div>';
      document.getElementById("contenido")!.appendChild(c);
    });
    const antes = await pg.evaluate(SIMB);
    assert.ok(
      antes.filter((c) => !c.includes("Pagado")).every((c) => c === "none" || c === "normal" || c === '""'),
      JSON.stringify(antes)
    );
    const colAntes = await pg.evaluate(
      () => getComputedStyle(document.querySelector("#prueba-estados .insignia.ok")!).color
    );
    await pg.evaluate(() => LP.a11y.poner({ estados: true }));
    const desp = await pg.evaluate(SIMB);
    assert.ok(
      desp.slice(0, 5).every((c) => c !== "none" && c !== "normal"),
      JSON.stringify(desp)
    );
    assert.equal(
      new Set(desp.slice(0, 3)).size,
      3,
      `ok, aviso y peligro llevan símbolos distintos: ${JSON.stringify(desp)}`
    );
    assert.ok(desp[5] !== desp[6] && desp[6] !== desp[7], JSON.stringify(desp));
    const colDesp = await pg.evaluate(
      () => getComputedStyle(document.querySelector("#prueba-estados .insignia.ok")!).color
    );
    assert.ok(colAntes !== colDesp, "los colores cambian a una paleta para daltonismo");
    // a screen reader does not read the symbol (the badge text already says the state)
    await ctx.close();
    paso(
      `Estados con símbolo distinto por estado (✓ ▲ ✖ ● …) y paleta apta para daltonismo (${pyList(desp.slice(0, 3))})`
    );
  }

  // ---------------------------------------------------------------- 6) dialogs: focus, Tab, Escape
  {
    const { ctx, pg } = await abrirApp();
    await pg.focus("#vendedor-actual");
    await pg.keyboard.press("Enter");
    await pg.waitForSelector(".modal");
    await pg.waitForTimeout(200);
    assert.ok(await pg.evaluate(() => !!document.activeElement!.closest(".modal")), "el foco entra al diálogo");
    assert.ok(
      await pg.evaluate(() => document.getElementById("app")!.hasAttribute("inert")),
      "lo de atrás queda inerte"
    );
    assert.ok(
      await pg.evaluate(
        () =>
          document.querySelector(".modal")!.getAttribute("aria-labelledby") === document.querySelector(".modal h2")!.id
      )
    );
    for (let i = 0; i < 14; i++) {
      await pg.keyboard.press("Tab");
      assert.ok(await pg.evaluate(() => !!document.activeElement!.closest(".modal")), "Tab no se escapa del diálogo");
    }
    for (let i = 0; i < 14; i++) {
      await pg.keyboard.press("Shift+Tab");
      assert.ok(
        await pg.evaluate(() => !!document.activeElement!.closest(".modal")),
        "Shift+Tab no se escapa del diálogo"
      );
    }
    await pg.keyboard.press("Escape");
    await pg.waitForSelector(".modal", { state: "detached" });
    await pg.waitForFunction(() => document.activeElement!.id === "vendedor-actual", undefined, { timeout: 3000 }); // focus returns to where it was
    assert.ok(!(await pg.evaluate(() => document.getElementById("app")!.hasAttribute("inert"))));
    // two stacked dialogs
    await pg.evaluate(() => {
      LP.ui.modal({ titulo: "Uno", html: '<input id="u1" aria-label="u1">', botones: [{ texto: "Cerrar uno" }] });
    });
    await pg.waitForTimeout(120);
    await pg.evaluate(() => {
      LP.ui.modal({ titulo: "Dos", html: '<input id="d1" aria-label="d1">', botones: [{ texto: "Cerrar dos" }] });
    });
    await pg.waitForTimeout(120);
    assert.ok(
      await pg.evaluate(() => document.querySelectorAll(".modal-capa")[0].hasAttribute("inert")),
      "el diálogo de abajo queda inerte"
    );
    for (let i = 0; i < 8; i++) {
      await pg.keyboard.press("Tab");
      assert.ok(
        await pg.evaluate(
          () =>
            document.activeElement!.closest(".modal h2, .modal") &&
            document.activeElement!.closest(".modal-capa") === document.querySelectorAll(".modal-capa")[1]
        )
      );
    }
    await pg.keyboard.press("Escape");
    await pg.waitForFunction(() => document.querySelectorAll(".modal-capa").length === 1); // the exit transition ends first
    assert.ok(!(await pg.evaluate(() => document.querySelector(".modal-capa")!.hasAttribute("inert"))));
    await pg.keyboard.press("Escape");
    await pg.waitForSelector(".modal", { state: "detached" });
    await ctx.close();
    paso(
      "Diálogos: el foco entra, Tab y Shift+Tab dan la vuelta, lo de atrás es inerte, Escape cierra y el foco regresa; también con dos apilados"
    );
  }

  // ---------------------------------------------------------------- 7) skip to content, lang, aria-live, landmarks
  {
    let { ctx, pg } = await abrirApp();
    const hash0 = await pg.evaluate(() => location.hash);
    await pg.keyboard.press("Tab");
    assert.equal(
      await pg.evaluate(() => document.activeElement!.id),
      "a11y-saltar",
      "el primer Tab llega al enlace de salto"
    );
    const caja = await pg.locator("#a11y-saltar").boundingBox();
    assert.ok(caja && caja.y >= 0 && caja.height >= 40, JSON.stringify(caja));
    await pg.keyboard.press("Enter");
    assert.ok(
      (await pg.evaluate(() => document.activeElement!.id)) === "contenido" &&
        (await pg.evaluate(() => location.hash)) === hash0
    );
    paso("Enlace 'saltar al contenido': primer Tab, visible, lleva el foco al contenido sin cambiar la ruta");
    assert.ok(
      (await pg.evaluate(() => document.querySelectorAll("main").length)) === 1 &&
        (await pg.evaluate(() => document.querySelectorAll("nav[aria-label]").length)) >= 2
    );
    await ir(pg, "ventas");
    assert.equal(
      await pg.evaluate(() => document.activeElement!.id),
      "titulo",
      "al cambiar de pantalla el foco va al título"
    );
    assert.equal(
      await pg.evaluate(() => {
        const t = document.getElementById("toasts")!;
        return t.getAttribute("aria-live");
      }),
      "polite"
    );
    await pg.evaluate(() => {
      LP.ui.toast("Hecho", {});
      LP.ui.toast("Fallo", { tipo: "peligro" });
    });
    assert.deepEqual(
      await pg.evaluate(() => [...document.querySelectorAll("#toasts .toast")].map((t) => t.getAttribute("role"))),
      ["status", "alert"]
    );
    assert.ok(
      await pg.evaluate(
        () =>
          !!document.querySelector("#a11y-aviso[aria-live=polite]") &&
          !!document.querySelector("#a11y-alerta[aria-live=assertive]")
      )
    );
    await pg.evaluate(() => LP.a11y.anunciar("Sin conexión"));
    await pg.waitForTimeout(200);
    assert.equal(await pg.evaluate(() => document.getElementById("a11y-aviso")!.textContent), "Sin conexión");
    await pg.evaluate(() => {
      LP.i18n = { idioma: () => "en" };
      LP.a11y.sincronizarIdioma();
    });
    assert.equal(await pg.evaluate(() => document.documentElement.lang), "en");
    await pg.evaluate(() => {
      LP.i18n = { idioma: () => "es" };
      document.dispatchEvent(new Event("lp:idioma"));
    });
    assert.equal(await pg.evaluate(() => document.documentElement.lang), "es");
    await ctx.close();
    paso(
      "Foco al título al cambiar de pantalla, avisos aria-live (status/alert), regiones del lector y <html lang> que sigue al idioma"
    );
    ({ ctx, pg } = await loginFalso());
    assert.ok(
      (await pg.isVisible("#a11y-login-boton")) &&
        (await pg.evaluate(() => document.getElementById("app")!.hasAttribute("inert")))
    );
    assert.equal(
      await pg.evaluate(
        () => [...document.querySelectorAll("main, [role=main]")].filter((e) => !e.closest("[inert]")).length
      ),
      1,
      "una sola región main fuera de lo inerte"
    );
    await pg.click("#a11y-login-boton");
    await pg.waitForSelector(".a11y-panel");
    await pg.check("input[type=checkbox][data-k=contraste]");
    await pg.locator(".a11y-paso", { hasText: "130" }).click();
    assert.equal(
      await pg.evaluate(
        () =>
          `${document.documentElement.getAttribute("data-a11y-contraste")}${document.documentElement.getAttribute("data-a11y-texto")}`
      ),
      "1130"
    );
    await pg.keyboard.press("Escape");
    await pg.waitForSelector(".modal", { state: "detached" });
    await pg.waitForFunction(() => document.activeElement!.id === "a11y-login-boton", undefined, { timeout: 3000 });
    await pg.reload();
    await pg.waitForSelector("#lg-correo");
    assert.equal(await pg.evaluate(() => document.documentElement.getAttribute("data-a11y-contraste")), "1");
    await ctx.close();
    paso(
      "Pantalla de inicio de sesión: botón de accesibilidad, ajustes que se aplican al instante y se recuerdan al recargar"
    );
  }

  // ---------------------------------------------------------------- 8) settings: Settings, persistence, brand, no flicker
  {
    let { ctx, pg } = await abrirApp();
    await ir(pg, "config");
    assert.equal(await pg.locator('.cfg-nav a[href="#/config/accesibilidad"]').count(), 1);
    await pg.click('.cfg-nav a[href="#/config/accesibilidad"]');
    await pg.waitForSelector("#sec-accesibilidad .a11y-panel");
    assert.equal(await pg.locator("#cfg-panel-host section[id^='sec-']").count(), 1);
    let sec = pg.locator("#sec-accesibilidad");
    for (const r of ["100", "115", "130", "150"]) {
      assert.equal(await sec.locator(`input[type=radio][value="${r}"]`).count(), 1);
    }
    for (const k of ["contraste", "movimiento", "toques", "negrita", "espaciado", "fuente", "estados"]) {
      await sec.locator(`input[data-k=${k}]`).check();
      assert.equal(await pg.evaluate((k) => document.documentElement.getAttribute("data-a11y-" + k), k), "1", k);
    }
    await sec.locator(".a11y-paso", { hasText: "115" }).click();
    const g = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("routero:anon:a11y")!));
    assert.ok(
      g.texto === 115 &&
        ["contraste", "movimiento", "toques", "negrita", "espaciado", "fuente", "estados"].every((k) => g[k]),
      JSON.stringify(g)
    );
    assert.ok(
      (await pg.evaluate(() => getComputedStyle(document.body).fontFamily)).startsWith(
        '"Atkinson Hyperlegible", Verdana'
      ) || (await pg.evaluate(() => getComputedStyle(document.body).fontFamily)).includes("Verdana")
    );
    await pg.reload();
    await pg.waitForSelector("body.listo");
    assert.ok(
      (await pg.evaluate(() => LP.a11y.actual().texto)) === 115 &&
        (await pg.evaluate(() => LP.a11y.actual().contraste)) === true
    );
    // high contrast overrides the company's brand colors
    await pg.evaluate(() => LP.marca.vistaPrevia({ colorPrincipal: "#7A1020", colorAcento: "#C2410C" }));
    assert.equal(
      await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
      "rgb(0, 0, 0)",
      "contraste alto reemplaza el color de la barra de la marca"
    );
    await pg.evaluate(() => LP.a11y.poner({ contraste: false }));
    assert.equal(
      await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
      "rgb(122, 16, 32)",
      "sin contraste alto vuelve la marca"
    );
    await pg.evaluate(() => LP.a11y.poner({ contraste: true }));
    sec = pg.locator("#sec-accesibilidad");
    await sec.locator("[data-a11y-reiniciar]").click();
    assert.ok(await pg.evaluate(() => sessionStorage.getItem("routero:anon:a11y")));
    assert.equal(await pg.evaluate(() => localStorage.length), 0, "never localStorage");
    assert.deepEqual(await pg.evaluate(() => LP.a11y.actual()), await pg.evaluate(() => LP.a11y.fabrica()));
    assert.equal(
      await pg.evaluate(
        () => document.documentElement.getAttributeNames().filter((a) => a.startsWith("data-a11y")).length
      ),
      0
    );
    await ctx.close();
    paso(
      "Configuración → Accesibilidad: las 4 tallas y los 7 interruptores aplican, se guardan en routero:a11y, sobreviven a recargar, pisan la marca y se pueden restablecer"
    );
    // no flicker: before any other script runs the <html> already carries the attributes
    ({ ctx, pg } = await pagina(undefined, { texto: 130, contraste: true }));
    await pg.goto(url, { waitUntil: "commit" });
    await pg.waitForFunction(() => document.readyState !== "loading" || document.body);
    const primero = await pg.evaluate(
      () =>
        document.documentElement.getAttribute("data-a11y-contraste") +
        "/" +
        document.documentElement.getAttribute("data-a11y-texto")
    );
    assert.equal(primero, "1/130", primero);
    await pg.waitForLoadState("domcontentloaded");
    assert.ok(
      await pg.evaluate(() => {
        // head: [test flags] → LP.prefs (02-preferencias) → LP.a11y (18-accesibilidad); nothing else before them
        const s = [...document.head.querySelectorAll("script")];
        const p = s.findIndex((x) => /02-preferencias|cabecera\./.test(x.src) || /LP\.prefs\s*=/.test(x.textContent!));
        const i = s.findIndex((x) => /18-accesibilidad|cabecera\./.test(x.src) || /LP\.a11y\s*=/.test(x.textContent!));
        return p >= 0 && p <= 1 && i >= 0 && i <= 2 && (p < i || p === i);
      }),
      "los scripts de preferencias y accesibilidad van en el <head>, antes de todo lo demás"
    );
    await ctx.close();
    paso("Los ajustes se aplican desde el <head>, antes de pintar (sin parpadeo)");
  }

  // ---------------------------------------------------------------- 9) no console errors
  {
    const { ctx, pg } = await abrirApp([390, 844], { texto: 150, toques: true, estados: true, contraste: true });
    for (const r of RUTAS) await ir(pg, r);
    await ctx.close();
    if (errores.length)
      throw new assert.AssertionError({ message: `errores de consola: ${pyList(errores.slice(0, 5))}` });
    paso("Sin errores ni avisos en la consola");
  }
}

/** Python's repr of a list of strings (for printed messages). */
function pyList(l: string[]): string {
  return (
    "[" +
    l.map((s) => (s.includes("'") && !s.includes('"') ? `"${s}"` : `'${s.replace(/'/g, "\\'")}'`)).join(", ") +
    "]"
  );
}

function informe(): void {
  console.log("\n  Resumen axe (serias+críticas: nodos/reglas · otras: nodos/reglas)");
  const filas = [...RESUMEN.values()].sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0
  );
  for (const [p, m, g1, g2, o1, o2] of filas) {
    console.log(
      `   ${p.padEnd(34)} ${m.padEnd(18)} graves ${String(g1).padStart(3)}/${g2}  otras ${String(o1).padStart(3)}/${o2}`
    );
  }
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).filter((a) => a === "index" || a === "dist");
  const lista = cuales.length ? cuales : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const c of lista) {
    console.log(`\n== accesibilidad: ${rutas[c]} ==`);
    try {
      await correr(c, "file://" + rutas[c], nav);
      console.log("  OK");
    } catch (e) {
      fallas += 1;
      console.log(`  FALLA: ${e instanceof Error ? e.message : String(e)}`);
      console.error(e);
    }
    if (INFORME) informe();
  }
  await nav.close();
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
