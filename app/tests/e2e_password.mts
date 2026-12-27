/*
  tests/e2e_password.mts — the new-password field (js/15-password.js) on "Create my company" and on the reset-link screen.
  Simulated Supabase (the fake server of e2e_login.mts): the real one is never touched.
  Cases: short / common / personal / long phrase (level, bars, name + tip, button state) · the typed text is never changed · a refused
  attempt makes the bars blink and keeps the text · paste and a password manager's fill · show/hide · polite live region that speaks after a
  pause, not on every key · server refuses (weak_password "pwned") → explained, nothing erased · success: the button confirms,
  then the app opens · reset link: same component, "Saving…", then the app · phone: the button does not move while the level
  changes · reduced motion (system and Settings → Accessibility): no transition or blink, same bars and text · nothing leaves the page (0 external
  requests, the password is never sent anywhere but the sign-up / update call) · 0 console errors.
  Usage: node tests/e2e_password.mts [index|dist]
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import { FakeServer, newSession, APP_ROOT, HOST, CORS, escapeText } from "./e2e_login.mts";

declare const LP: any;

const t = (pg: Page, key: string, p?: Record<string, unknown>) =>
  pg.evaluate(([k, q]) => (q && "n" in q ? LP.t.plural(k, q.n, q) : LP.t(k, q)), [key, p] as const);

async function run(url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (s: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${s}`);
  };
  const users = { "dueno@x.com": { clave: "clave1234", nombre: "Dora Dueña" } };
  const memberships = {
    "dueno@x.com": [{ empresa_id: "e-1", empresa: "Empresa Uno", rol: "dueno", marca: { nombre: "Empresa Uno" } }],
  };
  const errors: string[] = [];
  const PHRASE = "perro azul feliz salta";

  /** Up to "Choose your password" of a new account, on a project that doesn't ask to confirm the email. */
  const toFirstPassword = async (pg: Page, email: string) => {
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await pg.fill("#lg-correo", email);
    await pg.click("#lg-crear-ok");
    await pg.waitForSelector("#lg-k1");
  };

  /* ---------- first password of a new account ---------- */
  {
    const fake = new FakeServer(structuredClone(users), structuredClone(memberships));
    const { ctx, pg, errores: errs } = await newSession(nav, fake);
    await toFirstPassword(pg, "nueva@x.com");
    const k = pg.locator("#lg-k1"),
      b = pg.locator("#lg-guardar"),
      meter = pg.locator(".medidor-clave"),
      text = pg.locator(".medidor-texto"),
      level = pg.locator(".medidor-nivel"),
      hint = pg.locator(".medidor-pista");
    await expect(meter).toHaveCount(1);
    await expect(meter).toHaveAttribute("aria-hidden", "true");
    await expect(pg.locator(".medidor-barra")).toHaveCount(4);
    await expect(meter).toHaveAttribute("data-lleno", "0");
    await expect(level).toHaveText("");
    await expect(k).toHaveAttribute("autocomplete", "new-password");
    await expect(k).toHaveAttribute("type", "password");
    await expect(k).toHaveAttribute("aria-describedby", (await text.getAttribute("id")) as string);
    await expect(text).toHaveText(await t(pg, "clave.vacia"));
    await expect(b).toHaveClass(/btn-espera/);
    await expect(b).toBeEnabled();
    step("Empty: four unlit bars, no level name, a tip in words, new-password autocomplete, button muted but enabled");

    await pg.fill("#lg-nombre", "Dora");
    await k.fill("abc");
    await expect(meter).toHaveAttribute("data-motivo", "corta");
    await expect(meter).toHaveAttribute("data-lleno", "1");
    await expect(level).toHaveText(await t(pg, "clave.nivel.corta"));
    await expect(hint).toHaveText(await t(pg, "clave.corta", { n: 5 }));
    await b.click();
    await expect(pg.locator("#lg-error")).toHaveText(await t(pg, "login.5"));
    await expect(meter).toHaveClass(/medidor-rechazo/);
    await expect(k).toHaveValue("abc");
    assert.equal(fake.llamadas.filter((c) => c[1] === "/auth/v1/user").length, 0);
    step(
      "Short: says how many characters are missing; one red bar; a click makes the bars blink, explains, sends nothing, keeps 'abc'"
    );

    // bars lit and their colour: [lit count, colour of the first bar, colour of an unlit bar]
    const bars = async () =>
      pg.evaluate(() => {
        const b = [...document.querySelectorAll(".medidor-barra")].map((n) => getComputedStyle(n).backgroundColor);
        const off = getComputedStyle(document.documentElement).getPropertyValue("--borde-suave").trim();
        return { b, apagado: off };
      });
    await pg.waitForTimeout(300);
    const bShort = await bars();
    await k.fill("clave1234");
    await expect(meter).toHaveAttribute("data-motivo", "comun");
    await expect(level).toHaveText(await t(pg, "clave.nivel.debil"));
    await expect(hint).toHaveText(await t(pg, "clave.comun"));
    await expect(b).not.toHaveClass(/btn-espera/);
    await k.fill("Password123!");
    await expect(meter).toHaveAttribute("data-motivo", "comun");
    await k.fill("nueva2024xy");
    await expect(meter).toHaveAttribute("data-motivo", "personal");
    await expect(hint).toHaveText(await t(pg, "clave.personal"));
    await k.fill("zzzzzzzzk");
    await expect(meter).toHaveAttribute("data-motivo", "repetida");
    await k.fill("una frase muy larga ".repeat(4));
    await expect(meter).toHaveAttribute("data-motivo", "larga");
    await expect(hint).toHaveText(await t(pg, "clave.larga"));
    step(
      "Common (clave1234, Password123!), personal (built on the email) and repeated: weak, each with its own advice; over 72 characters (the server's limit) is flagged"
    );

    await k.fill("manzana1");
    await expect(meter).toHaveAttribute("data-nivel", "2");
    await expect(level).toHaveText(await t(pg, "clave.nivel.regular"));
    await expect(hint).toHaveText(await t(pg, "clave.regular"));
    await expect(meter).toHaveAttribute("data-lleno", "2");
    await pg.waitForTimeout(300);
    const bRegular = await bars();
    await k.fill("manzana roja");
    await expect(meter).toHaveAttribute("data-nivel", "3");
    await expect(meter).toHaveAttribute("data-lleno", "3");
    await expect(level).toHaveText(await t(pg, "clave.nivel.buena"));
    await expect(hint).toHaveText(await t(pg, "clave.buena"));
    await pg.waitForTimeout(300);
    const bGood = await bars();
    // short: bar 1 lit, the rest unlit; fair: 2 lit in another colour; good: 3 lit in a third colour; the 4th still unlit
    assert.notEqual(bShort.b[0], bShort.b[1], "short lights one bar");
    assert.equal(bShort.b[1], bShort.b[3]);
    assert.equal(bRegular.b[0], bRegular.b[1]);
    assert.notEqual(bRegular.b[1], bRegular.b[2]);
    assert.notEqual(bShort.b[0], bRegular.b[0], "short (red) and fair (amber) differ");
    assert.notEqual(bRegular.b[0], bGood.b[0], "fair (amber) and good (green) differ");
    assert.equal(bGood.b[3], bShort.b[3], "good leaves the 4th bar unlit");
    step(`Bars light up by level: short 1 (${bShort.b[0]}) → fair 2 (${bRegular.b[0]}) → good 3 (${bGood.b[0]})`);

    await k.fill("");
    await k.pressSequentially(PHRASE, { delay: 5 });
    await expect(meter).toHaveAttribute("data-nivel", "4");
    await expect(meter).toHaveAttribute("data-lleno", "4");
    await expect(level).toHaveText(await t(pg, "clave.nivel.fuerte"));
    await expect(hint).toHaveText("");
    await expect(b).toHaveClass(/btn-listo/);
    await pg.waitForTimeout(300);
    const bStrong = await bars();
    assert.ok(bStrong.b.every((c) => c === bStrong.b[0]) && bStrong.b[0] === bGood.b[0], JSON.stringify(bStrong));
    const brand = await pg.evaluate(
      () => getComputedStyle(document.querySelector(".medidor-nivel")!, "::before").content
    );
    assert.match(brand, /✓/);
    step("A four-word phrase is strong: all four bars green, '✓ Strong' with no tip, the button plays 'ready'");

    // live region: one polite announcement after the pause, not one per key
    const live = pg.locator(".medidor-clave ~ [aria-live='polite']");
    await expect(live).toHaveAttribute("role", "status");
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
    const announcements = await pg.evaluate(() => (window as any).__anuncios);
    assert.ok(announcements <= 2, "announcements while typing 30 characters: " + announcements);
    await expect(live).toHaveText(await t(pg, "clave.nivel.fuerte"));
    step(`aria-live polite speaks after the pause (${announcements} update(s) for 30 keys), never on every key`);

    // show / hide, paste and a password manager's fill
    await pg.click("[data-ver='lg-k1']");
    await expect(k).toHaveAttribute("type", "text");
    await pg.click("[data-ver='lg-k1']");
    await expect(k).toHaveAttribute("type", "password");
    const pasted = await pg.evaluate(() => {
      const i = document.querySelector<HTMLInputElement>("#lg-k1")!;
      const dt = new DataTransfer();
      dt.setData("text/plain", "x");
      const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
      i.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    assert.equal(pasted, false, "paste is never blocked");
    await k.fill("");
    await k.focus();
    await pg.keyboard.insertText("x7#Kq9!mP2$vL4wz");
    await expect(meter).toHaveAttribute("data-nivel", "4");
    // a manager that sets .value and fires input (as 1Password/Bitwarden do)
    await pg.evaluate(() => {
      const i = document.querySelector<HTMLInputElement>("#lg-k1")!;
      i.value = "Wq8!tz3#Lm0$Rb6n";
      i.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(meter).toHaveAttribute("data-nivel", "4");
    await expect(k).toHaveValue("Wq8!tz3#Lm0$Rb6n");
    step("Show/hide works, paste is not blocked, a generated 16-character password (pasted or filled) is strong");

    // server refuses: weak_password because it is in a leak. Explained, nothing erased.
    await pg.route(new RegExp("^https://" + escapeText(HOST) + "/auth/v1/user"), (route) =>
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
    await k.fill(PHRASE);
    await pg.fill("#lg-k2", PHRASE);
    await b.click();
    await expect(pg.locator("#lg-error")).toHaveText(await t(pg, "login.debilFiltrada"));
    await expect(k).toHaveValue(PHRASE);
    await expect(pg.locator("#lg-nombre")).toHaveValue("Dora");
    await expect(b).toHaveAttribute("aria-busy", "false");
    await expect(b).toBeEnabled();
    await expect(meter).toHaveClass(/medidor-rechazo/);
    step("Server says weak (leaked): the reason is explained, the password and the rest of the form stay as typed");

    // a reload in the middle comes back to this screen: the account has no password yet
    await pg.goto(url);
    await pg.waitForSelector("#lg-k1");
    await expect(pg.locator(".login-titulo")).toHaveText(await t(pg, "login.claveTitulo"));
    await pg.fill("#lg-nombre", "Dora");
    await k.fill(PHRASE);
    await pg.fill("#lg-k2", PHRASE);
    step("A reload before choosing comes back to the same screen");

    // success: busy → "✓ Password saved" → create the company
    await pg.unroute(new RegExp("^https://" + escapeText(HOST) + "/auth/v1/user"));
    await b.click();
    await expect(b).toHaveClass(/btn-hecho/);
    await expect(b).toHaveText("✓ " + (await t(pg, "login.claveGuardada")));
    await pg.waitForSelector("#lg-empresa");
    const high = fake.llamadas.filter((c) => c[1] === "/auth/v1/user" && c[2]);
    assert.equal(high.length, 1);
    assert.equal(high[0][2].password, PHRASE, "the server receives exactly what was typed");
    assert.equal(high[0][2].data.nombre, "Dora");
    const form = fake.llamadas.filter((c) => c[1] === "/auth/v1/signup")[0][2].password;
    assert.ok(form.length > 30 && form !== PHRASE, "the sign-up form sent a random password");
    step("Success: the button confirms with a check, then create the company; the server got the password as typed");

    // the password never shows up in the console or in any other request
    assert.ok(!errs.some((e) => e.includes(PHRASE)));
    const others = fake.llamadas.filter((c) => c[1] !== "/auth/v1/user" && JSON.stringify(c).includes(PHRASE));
    assert.equal(others.length, 0, JSON.stringify(others.map((c) => c[1])));
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas.slice(0, 5)));
    errors.push(...errs);
    await ctx.close();
  }

  /* ---------- keyboard only ---------- */
  {
    const fake = new FakeServer(structuredClone(users), structuredClone(memberships));
    const { ctx, pg, errores: errs } = await newSession(nav, fake);
    await pg.goto(url + "?crear=1");
    await pg.waitForSelector("#lg-crear-ok");
    await pg.focus("#lg-correo");
    await pg.keyboard.type("teclado@x.com");
    await pg.keyboard.press("Enter");
    await pg.waitForSelector("#lg-k1");
    await pg.focus("#lg-nombre");
    await pg.keyboard.press("Tab");
    assert.equal(await pg.evaluate(() => document.activeElement!.id), "lg-k1");
    await pg.keyboard.type("lluvia sobre el techo de zinc");
    await pg.keyboard.press("Tab");
    assert.equal(await pg.evaluate(() => document.activeElement!.getAttribute("data-ver")), "lg-k1");
    const focus = await pg.evaluate(() => {
      const s = getComputedStyle(document.activeElement!);
      return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
    });
    assert.ok(focus, "visible focus on the show button");
    await pg.focus("#lg-k2");
    await pg.keyboard.type("lluvia sobre el techo de zinc");
    await pg.keyboard.press("Enter");
    await pg.waitForSelector("#lg-empresa");
    step("Keyboard only: Tab reaches the field and Show (visible focus), Enter creates the account");
    errors.push(...errs);
    await ctx.close();
  }

  /* ---------- reset link: same component ---------- */
  {
    const fake = new FakeServer(structuredClone(users), structuredClone(memberships));
    const { ctx, pg, errores: errs } = await newSession(nav, fake);
    const s = fake.sesion("dueno@x.com");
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
    assert.equal(fake.usuarios["dueno@x.com"].clave, "mi gato duerme en la ventana");
    step("Reset link: the same bars and texts, short is refused without erasing, then '✓ Password saved' and the app");
    errors.push(...errs.filter((e) => !/refresh/i.test(e)));
    await ctx.close();
  }

  /* ---------- phone: nothing moves ---------- */
  {
    const fake = new FakeServer(structuredClone(users), structuredClone(memberships));
    const { ctx, pg, errores: errs } = await newSession(nav, fake);
    await pg.setViewportSize({ width: 360, height: 740 });
    await toFirstPassword(pg, "telefono@x.com");
    const y = async () => (await pg.locator("#lg-guardar").boundingBox())!.y;
    const base = await y();
    for (const v of ["a", "abcdefg", "clave1234", "11111111", "manzana1", "manzana roja", PHRASE, ""]) {
      await pg.fill("#lg-k1", v);
      await pg.waitForTimeout(320);
      assert.equal(await y(), base, `the button moved with "${v}"`);
    }
    const width = await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    assert.ok(width, "no horizontal overflow at 360 px");
    step("Phone 360 px: the button stays put through every level (texts reserve their lines), no sideways overflow");
    errors.push(...errs);
    await ctx.close();
  }

  /* ---------- reduced motion: system setting and Settings → Accessibility ---------- */
  for (const mode of ["sistema", "ajuste"] as const) {
    const fake = new FakeServer(structuredClone(users), structuredClone(memberships));
    const { ctx, pg, errores: errs } = await newSession(nav, fake);
    if (mode === "sistema") await pg.emulateMedia({ reducedMotion: "reduce" });
    await toFirstPassword(pg, "calma@x.com");
    if (mode === "ajuste") await pg.evaluate(() => document.documentElement.setAttribute("data-a11y-movimiento", ""));
    await pg.fill("#lg-k1", "manzana1");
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
    step(`Reduced motion (${mode}): the same bars and texts, no colour fade and no blink`);
    errors.push(...errs);
    await ctx.close();
  }

  assert.ok(!errors.length, JSON.stringify(errors.slice(0, 5)));
  step("0 console errors");
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(APP_ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== new password: ${routes[c]} ==`);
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
