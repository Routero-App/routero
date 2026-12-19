/*
  pruebas/e2e_clave.mts — the new-password field (js/15-clave.js) on "Create my company" and on the reset-link screen.
  Simulated Supabase (the fake server of e2e_login.mts): the real one is never touched.
  Cases: short / common / personal / long phrase (level, bars, name + tip, button state) · the typed text is never changed · a refused
  attempt makes the bars blink and keeps the text · paste and a password manager's fill · show/hide · polite live region that speaks after a
  pause, not on every key · server refuses (weak_password "pwned") → explained, nothing erased · success: the button confirms,
  then the app opens · reset link: same component, "Saving…", then the app · phone: the button does not move while the level
  changes · reduced motion (system and Settings → Accessibility): no transition or blink, same bars and text · nothing leaves the page (0 external
  requests, the password is never sent anywhere but the sign-up / update call) · 0 console errors.
  Usage: node pruebas/e2e_clave.mts [index|dist]
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import { Falso, nuevo, RAIZ, HOST, CORS, escapar } from "./e2e_login.mts";

declare const LP: any;

const t = (pg: Page, clave: string, p?: Record<string, unknown>) =>
  pg.evaluate(([k, q]) => (q && "n" in q ? LP.t.plural(k, q.n, q) : LP.t(k, q)), [clave, p] as const);

async function correr(url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (s: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${s}`);
  };
  const usuarios = { "dueno@x.com": { clave: "clave1234", nombre: "Dora Dueña" } };
  const membresias = {
    "dueno@x.com": [{ empresa_id: "e-1", empresa: "Empresa Uno", rol: "dueno", marca: { nombre: "Empresa Uno" } }],
  };
  const errores: string[] = [];
  const FRASE = "perro azul feliz salta";

  /* ---------- Create my company ---------- */
  {
    const falso = new Falso(structuredClone(usuarios), structuredClone(membresias));
    const { ctx, pg, errores: errs } = await nuevo(nav, falso);
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    const k = pg.locator("#lg-clave"),
      b = pg.locator("#lg-crear-ok"),
      medidor = pg.locator(".medidor-clave"),
      texto = pg.locator(".medidor-texto"),
      nivel = pg.locator(".medidor-nivel"),
      pista = pg.locator(".medidor-pista");
    await expect(medidor).toHaveCount(1);
    await expect(medidor).toHaveAttribute("aria-hidden", "true");
    await expect(pg.locator(".medidor-barra")).toHaveCount(4);
    await expect(medidor).toHaveAttribute("data-lleno", "0");
    await expect(nivel).toHaveText("");
    await expect(k).toHaveAttribute("autocomplete", "new-password");
    await expect(k).toHaveAttribute("type", "password");
    await expect(k).toHaveAttribute("aria-describedby", (await texto.getAttribute("id")) as string);
    await expect(texto).toHaveText(await t(pg, "clave.vacia"));
    await expect(b).toHaveClass(/btn-espera/);
    await expect(b).toBeEnabled();
    paso("Empty: four unlit bars, no level name, a tip in words, new-password autocomplete, button muted but enabled");

    await pg.fill("#lg-empresa", "Distribuidora Sol");
    await pg.fill("#lg-nombre", "Dora");
    await pg.fill("#lg-correo", "nueva@x.com");
    await k.fill("abc");
    await expect(medidor).toHaveAttribute("data-motivo", "corta");
    await expect(medidor).toHaveAttribute("data-lleno", "1");
    await expect(nivel).toHaveText(await t(pg, "clave.nivel.corta"));
    await expect(pista).toHaveText(await t(pg, "clave.corta", { n: 5 }));
    await b.click();
    await expect(pg.locator("#lg-error")).toHaveText(await t(pg, "login.5"));
    await expect(medidor).toHaveClass(/medidor-rechazo/);
    await expect(k).toHaveValue("abc");
    assert.equal(falso.llamadas.filter((c) => c[1] === "/auth/v1/signup").length, 0);
    paso(
      "Short: says how many characters are missing; one red bar; a click makes the bars blink, explains, sends nothing, keeps 'abc'"
    );

    // bars lit and their colour: [lit count, colour of the first bar, colour of an unlit bar]
    const barras = async () =>
      pg.evaluate(() => {
        const b = [...document.querySelectorAll(".medidor-barra")].map((n) => getComputedStyle(n).backgroundColor);
        const apagado = getComputedStyle(document.documentElement).getPropertyValue("--borde-suave").trim();
        return { b, apagado };
      });
    await pg.waitForTimeout(300);
    const bCorta = await barras();
    await k.fill("clave1234");
    await expect(medidor).toHaveAttribute("data-motivo", "comun");
    await expect(nivel).toHaveText(await t(pg, "clave.nivel.debil"));
    await expect(pista).toHaveText(await t(pg, "clave.comun"));
    await expect(b).not.toHaveClass(/btn-espera/);
    await k.fill("Password123!");
    await expect(medidor).toHaveAttribute("data-motivo", "comun");
    await k.fill("nueva2024xy");
    await expect(medidor).toHaveAttribute("data-motivo", "personal");
    await expect(pista).toHaveText(await t(pg, "clave.personal"));
    await k.fill("zzzzzzzzk");
    await expect(medidor).toHaveAttribute("data-motivo", "repetida");
    await k.fill("una frase muy larga ".repeat(4));
    await expect(medidor).toHaveAttribute("data-motivo", "larga");
    await expect(pista).toHaveText(await t(pg, "clave.larga"));
    paso(
      "Common (clave1234, Password123!), personal (built on the email) and repeated: weak, each with its own advice; over 72 characters (the server's limit) is flagged"
    );

    await k.fill("manzana1");
    await expect(medidor).toHaveAttribute("data-nivel", "2");
    await expect(nivel).toHaveText(await t(pg, "clave.nivel.regular"));
    await expect(pista).toHaveText(await t(pg, "clave.regular"));
    await expect(medidor).toHaveAttribute("data-lleno", "2");
    await pg.waitForTimeout(300);
    const bRegular = await barras();
    await k.fill("manzana roja");
    await expect(medidor).toHaveAttribute("data-nivel", "3");
    await expect(medidor).toHaveAttribute("data-lleno", "3");
    await expect(nivel).toHaveText(await t(pg, "clave.nivel.buena"));
    await expect(pista).toHaveText(await t(pg, "clave.buena"));
    await pg.waitForTimeout(300);
    const bBuena = await barras();
    // short: bar 1 lit, the rest unlit; fair: 2 lit in another colour; good: 3 lit in a third colour; the 4th still unlit
    assert.notEqual(bCorta.b[0], bCorta.b[1], "short lights one bar");
    assert.equal(bCorta.b[1], bCorta.b[3]);
    assert.equal(bRegular.b[0], bRegular.b[1]);
    assert.notEqual(bRegular.b[1], bRegular.b[2]);
    assert.notEqual(bCorta.b[0], bRegular.b[0], "short (red) and fair (amber) differ");
    assert.notEqual(bRegular.b[0], bBuena.b[0], "fair (amber) and good (green) differ");
    assert.equal(bBuena.b[3], bCorta.b[3], "good leaves the 4th bar unlit");
    paso(`Bars light up by level: short 1 (${bCorta.b[0]}) → fair 2 (${bRegular.b[0]}) → good 3 (${bBuena.b[0]})`);

    await k.fill("");
    await k.pressSequentially(FRASE, { delay: 5 });
    await expect(medidor).toHaveAttribute("data-nivel", "4");
    await expect(medidor).toHaveAttribute("data-lleno", "4");
    await expect(nivel).toHaveText(await t(pg, "clave.nivel.fuerte"));
    await expect(pista).toHaveText("");
    await expect(b).toHaveClass(/btn-listo/);
    await pg.waitForTimeout(300);
    const bFuerte = await barras();
    assert.ok(bFuerte.b.every((c) => c === bFuerte.b[0]) && bFuerte.b[0] === bBuena.b[0], JSON.stringify(bFuerte));
    const marca = await pg.evaluate(
      () => getComputedStyle(document.querySelector(".medidor-nivel")!, "::before").content
    );
    assert.match(marca, /✓/);
    paso("A four-word phrase is strong: all four bars green, '✓ Strong' with no tip, the button plays 'ready'");

    // live region: one polite announcement after the pause, not one per key
    const vivo = pg.locator(".medidor-clave ~ [aria-live='polite']");
    await expect(vivo).toHaveAttribute("role", "status");
    await pg.evaluate(() => {
      const v = document.querySelector(".campo [aria-live='polite']")!;
      (window as any).__anuncios = 0;
      new MutationObserver(() => ((window as any).__anuncios += 1)).observe(v, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    await k.fill("");
    await k.pressSequentially("caballo correcto bateria grapa", { delay: 20 });
    await pg.waitForTimeout(1300);
    const anuncios = await pg.evaluate(() => (window as any).__anuncios);
    assert.ok(anuncios <= 2, "announcements while typing 30 characters: " + anuncios);
    await expect(vivo).toHaveText(await t(pg, "clave.nivel.fuerte"));
    paso(`aria-live polite speaks after the pause (${anuncios} update(s) for 30 keys), never on every key`);

    // show / hide, paste and a password manager's fill
    await pg.click("[data-ver='lg-clave']");
    await expect(k).toHaveAttribute("type", "text");
    await pg.click("[data-ver='lg-clave']");
    await expect(k).toHaveAttribute("type", "password");
    const pegado = await pg.evaluate(() => {
      const i = document.querySelector<HTMLInputElement>("#lg-clave")!;
      const dt = new DataTransfer();
      dt.setData("text/plain", "x");
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      i.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    assert.equal(pegado, false, "paste is never blocked");
    await k.fill("");
    await k.focus();
    await pg.keyboard.insertText("x7#Kq9!mP2$vL4wz");
    await expect(medidor).toHaveAttribute("data-nivel", "4");
    // a manager that sets .value and fires input (as 1Password/Bitwarden do)
    await pg.evaluate(() => {
      const i = document.querySelector<HTMLInputElement>("#lg-clave")!;
      i.value = "Wq8!tz3#Lm0$Rb6n";
      i.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(medidor).toHaveAttribute("data-nivel", "4");
    await expect(k).toHaveValue("Wq8!tz3#Lm0$Rb6n");
    paso("Show/hide works, paste is not blocked, a generated 16-character password (pasted or filled) is strong");

    // server refuses: weak_password because it is in a leak. Explained, nothing erased.
    await pg.route(new RegExp("^https://" + escapar(HOST) + "/auth/v1/signup"), (route) =>
      route.fulfill({
        status: 422,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify({
          code: "weak_password",
          message: "Password is known to be weak and easy to guess, please choose a different one.",
          weak_password: { reasons: ["pwned"] },
        }),
      })
    );
    await k.fill(FRASE);
    await pg.click("#lg-crear-ok");
    await expect(pg.locator("#lg-error")).toHaveText(await t(pg, "login.debilFiltrada"));
    await expect(k).toHaveValue(FRASE);
    await expect(pg.locator("#lg-correo")).toHaveValue("nueva@x.com");
    await expect(pg.locator("#lg-empresa")).toHaveValue("Distribuidora Sol");
    await expect(b).toHaveAttribute("aria-busy", "false");
    await expect(b).toBeEnabled();
    await expect(medidor).toHaveClass(/medidor-rechazo/);
    paso("Server says weak (leaked): the reason is explained, the password and the rest of the form stay as typed");

    // success: busy → "✓ Account created" → the app
    await pg.unroute(new RegExp("^https://" + escapar(HOST) + "/auth/v1/signup"));
    await pg.click("#lg-crear-ok");
    await expect(b).toHaveClass(/btn-hecho/);
    await expect(b).toHaveText("✓ " + (await t(pg, "login.cuentaCreada")));
    await pg.waitForSelector("#lg-crear-ok", { state: "detached", timeout: 15000 });
    const alta = falso.llamadas.filter((c) => c[1] === "/auth/v1/signup");
    assert.equal(alta.length, 1);
    assert.equal(alta[0][2].password, FRASE, "the server receives exactly what was typed");
    assert.ok(falso.llamadas.some((c) => c[1].endsWith("routero_crear_empresa")));
    paso("Success: the button confirms with a check, then the app opens; the server got the password exactly as typed");

    // the password never shows up in the console or in any other request
    assert.ok(!errs.some((e) => e.includes(FRASE)));
    const otras = falso.llamadas.filter((c) => c[1] !== "/auth/v1/signup" && JSON.stringify(c).includes(FRASE));
    assert.equal(otras.length, 0, JSON.stringify(otras.map((c) => c[1])));
    assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
    errores.push(...errs);
    await ctx.close();
  }

  /* ---------- keyboard only ---------- */
  {
    const falso = new Falso(structuredClone(usuarios), structuredClone(membresias));
    const { ctx, pg, errores: errs } = await nuevo(nav, falso);
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await pg.fill("#lg-empresa", "Teclado SA");
    await pg.focus("#lg-correo");
    await pg.keyboard.type("teclado@x.com");
    await pg.keyboard.press("Tab");
    assert.equal(await pg.evaluate(() => document.activeElement!.id), "lg-clave");
    await pg.keyboard.type("lluvia sobre el techo de zinc");
    await pg.keyboard.press("Tab");
    assert.equal(await pg.evaluate(() => document.activeElement!.getAttribute("data-ver")), "lg-clave");
    const foco = await pg.evaluate(() => {
      const s = getComputedStyle(document.activeElement!);
      return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
    });
    assert.ok(foco, "visible focus on the show button");
    await pg.focus("#lg-clave");
    await pg.keyboard.press("Enter");
    await pg.waitForSelector("#lg-crear-ok", { state: "detached", timeout: 15000 });
    paso("Keyboard only: Tab reaches the field and Show (visible focus), Enter creates the account");
    errores.push(...errs);
    await ctx.close();
  }

  /* ---------- reset link: same component ---------- */
  {
    const falso = new Falso(structuredClone(usuarios), structuredClone(membresias));
    const { ctx, pg, errores: errs } = await nuevo(nav, falso);
    const s = falso.sesion("dueno@x.com");
    const hash =
      "#access_token=" +
      s.access_token +
      "&refresh_token=r1&expires_in=3600&expires_at=" +
      (Math.floor(Date.now() / 1000) + 3600) +
      "&token_type=bearer&type=recovery";
    await pg.goto(url + hash);
    await pg.waitForSelector("#lg-k1");
    await expect(pg.locator("#lg-k1")).toHaveAttribute("autocomplete", "new-password");
    await expect(pg.locator("#lg-k2")).toHaveAttribute("autocomplete", "new-password");
    await expect(pg.locator(".medidor-clave")).toHaveCount(1);
    await pg.fill("#lg-k1", "corta");
    await pg.click("#lg-guardar");
    await expect(pg.locator("#lg-error")).toHaveText(await t(pg, "login.5"));
    await expect(pg.locator("#lg-k1")).toHaveValue("corta");
    await pg.fill("#lg-k1", "mi gato duerme en la ventana");
    await pg.fill("#lg-k2", "mi gato duerme en la ventana");
    await expect(pg.locator(".medidor-clave")).toHaveAttribute("data-nivel", "4");
    await pg.click("#lg-guardar");
    await expect(pg.locator("#lg-guardar")).toHaveText("✓ " + (await t(pg, "login.claveGuardada")));
    await pg.waitForSelector("#lg-guardar", { state: "detached", timeout: 15000 });
    assert.equal(falso.usuarios["dueno@x.com"].clave, "mi gato duerme en la ventana");
    paso("Reset link: the same bars and texts, short is refused without erasing, then '✓ Password saved' and the app");
    errores.push(...errs.filter((e) => !/refresh/i.test(e)));
    await ctx.close();
  }

  /* ---------- phone: nothing moves ---------- */
  {
    const falso = new Falso(structuredClone(usuarios), structuredClone(membresias));
    const { ctx, pg, errores: errs } = await nuevo(nav, falso);
    await pg.setViewportSize({ width: 360, height: 740 });
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    const y = async () => (await pg.locator("#lg-crear-ok").boundingBox())!.y;
    const base = await y();
    for (const v of ["a", "abcdefg", "clave1234", "11111111", "manzana1", "manzana roja", FRASE, ""]) {
      await pg.fill("#lg-clave", v);
      await pg.waitForTimeout(320);
      assert.equal(await y(), base, `the button moved with "${v}"`);
    }
    const ancho = await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.ok(ancho, "no horizontal overflow at 360 px");
    paso("Phone 360 px: the button stays put through every level (texts reserve their lines), no sideways overflow");
    errores.push(...errs);
    await ctx.close();
  }

  /* ---------- reduced motion: system setting and Settings → Accessibility ---------- */
  for (const modo of ["sistema", "ajuste"] as const) {
    const falso = new Falso(structuredClone(usuarios), structuredClone(membresias));
    const { ctx, pg, errores: errs } = await nuevo(nav, falso);
    if (modo === "sistema") await pg.emulateMedia({ reducedMotion: "reduce" });
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    if (modo === "ajuste") await pg.evaluate(() => document.documentElement.setAttribute("data-a11y-movimiento", ""));
    await pg.fill("#lg-clave", "manzana1");
    await expect(pg.locator(".medidor-clave")).toHaveAttribute("data-lleno", "2");
    const r = await pg.evaluate(() => ({
      transicion: getComputedStyle(document.querySelector(".medidor-barra")!).transitionDuration,
      pista: document.querySelector(".medidor-pista")!.textContent,
    }));
    assert.equal(r.transicion, "0s");
    assert.equal(r.pista, await t(pg, "clave.regular"));
    const anim = await pg.evaluate(() => {
      document.querySelector(".medidor-clave")!.classList.add("medidor-rechazo");
      return getComputedStyle(document.querySelector(".medidor-barra")!).animationName;
    });
    assert.equal(anim, "none");
    paso(`Reduced motion (${modo}): the same bars and texts, no colour fade and no blink`);
    errores.push(...errs);
    await ctx.close();
  }

  assert.ok(!errores.length, JSON.stringify(errores.slice(0, 5)));
  paso("0 console errors");
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== new password: ${rutas[c]} ==`);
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
