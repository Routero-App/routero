/* All pricing, Auth and Supabase traffic is simulated. No real payment/card data. */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";
import { Subscriptions } from "./e2e_subscriptions.mts";

declare const LP: any; // page global of the app

class Billing extends Subscriptions {
  catalog_calls: L.Json[] = [];
  fail = false;
  empty = false;
  month = 6900;
  fn_calls: [string, L.Json, string][] = [];
  fn_status = 200;
  fn_url: string | null = null;
  oferta: L.Json = null;
  oferta_calls: L.Json[] = [];

  constructor(role = "dueno") {
    super(false);
    this.membresias["dueno@x.com"][0]["rol"] = role;
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    if (req.url().includes("/functions/v1/")) {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
      const fn = (req.url().split("/functions/v1/").at(-1) as string).split("?")[0];
      this.fn_calls.push([fn, JSON.parse(req.postData() || "{}"), req.headers()["authorization"] ?? ""]);
      const h = { ...L.CORS, "content-type": "application/json" };
      if (this.fn_status !== 200)
        return route.fulfill({
          status: this.fn_status,
          headers: h,
          body: JSON.stringify({ error: "Online payments are not enabled yet" }),
        });
      const url =
        this.fn_url ||
        (fn === "crear-checkout"
          ? "https://checkout.stripe.com/c/pay/cs_test_1"
          : "https://billing.stripe.com/p/session/test_1");
      return route.fulfill({ status: 200, headers: h, body: JSON.stringify({ url }) });
    }
    const name = (req.url().split("/rpc/").at(-1) as string).split("?")[0];
    if (name === "routero_oferta_disponible") {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
      this.oferta_calls.push(JSON.parse(req.postData() || "{}"));
      return route.fulfill({
        status: 200,
        headers: { ...L.CORS, "content-type": "application/json" },
        body: JSON.stringify(this.oferta || { disponible: false }),
      });
    }
    if (name !== "routero_catalogo_planes") return super.manejar(route, req);
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
    this.catalog_calls.push(JSON.parse(req.postData() || "{}"));
    const plans = (
      [
        ["esencial", "Essential", 3900, 3],
        ["distribucion", "Distribution", this.month, 7],
        ["business", "Business", 11900, 15],
      ] as [string, string, number, number][]
    ).map(([i, n, price, users]) => ({
      id: i,
      nombre: n,
      moneda: "USD",
      mensual_centavos: price,
      alta_centavos: 0,
      asistencia_centavos: 9900,
      usuarios: users,
      modulos: ["inventario", "cobros", "impresion", ...(i !== "esencial" ? ["entregas"] : [])],
      version: 1,
      anual_centavos: price * 10,
      persona_extra_centavos: 1500,
      propio: false,
      en_linea: this.pagos && i !== "esencial",
      en_linea_anual: this.pagos && i !== "esencial",
    }));
    const data = {
      planes: this.empty ? [] : plans,
      actual: { plan_id: "prueba", dias_prueba: 7 },
      pagos_habilitados: this.pagos,
      facturacion: this.facturacion,
    };
    return route.fulfill({
      status: this.fail ? 503 : 200,
      headers: { ...L.CORS, "content-type": "application/json" },
      body: JSON.stringify(this.fail ? { message: "offline" } : data),
    });
  }
}

/** Performs `accion` and waits for the page to navigate to `patron` (Python: `with pg.expect_navigation(url=...)`). */
async function navigatesTo(pg: Page, pattern: string, action: () => Promise<void>): Promise<void> {
  await Promise.all([pg.waitForURL(pattern), action()]);
}

async function run(kind: string, url: string, browser: Browser, lang: string): Promise<void> {
  {
    const fake = new Billing();
    const { ctx, pg, errores: errors } = await L.newSession(browser, fake, 'window.LP_IDIOMA_INICIAL="' + lang + '";');
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan";
    });
    await expect(pg.locator('a[href="#/plan/billing"]')).toBeVisible();
    assert.equal(await pg.locator("#plan-portal").count(), 0, "no Stripe customer: no Manage billing on My plan");
    assert.equal(await pg.locator("#plan-ends").count(), 0, "a plan that renews says nothing about ending");
    await pg.locator('a[href="#/plan/billing"]').click();
    await expect(pg.locator("#fact-summary")).toBeVisible();
    assert.deepEqual(fake.catalog_calls.at(-1), { p_empresa: "e-1" });
    assert.equal(await pg.locator('[name="fact-plan"]:checked').inputValue(), "distribucion");
    assert.ok((await pg.locator("#fact-card").isDisabled()) && (await pg.locator("#fact-email").isDisabled()));
    assert.ok(
      (await pg.locator(".fact-terms input:enabled").count()) === 0 &&
        (await pg.locator(".fact-terms input:checked").count()) === 0
    );
    await expect(pg.locator("#fact-summary")).toContainText("69");
    await pg.check("#fact-assisted");
    await expect(pg.locator("#fact-summary")).toContainText("168");
    const before = await pg.evaluate(() => JSON.stringify(LP.datos.cola().ops));
    await pg.click("#fact-review");
    await expect(pg.locator(".modal")).toContainText("168");
    await pg.keyboard.press("Escape");
    assert.ok(!fake.cambios.length && (await pg.evaluate(() => JSON.stringify(LP.datos.cola().ops))) === before);
    await pg.locator('[data-fact-card="business"]').click();
    await expect(pg.locator("#fact-summary")).toContainText("218");
    await pg.uncheck("#fact-assisted");
    await expect(pg.locator("#fact-summary")).toContainText("119");
    fake.month = 7100;
    await pg.locator('[data-fact-card="distribucion"]').click();
    await pg.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(pg.locator("#fact-summary")).toContainText("71");
    await pg.locator('[name="fact-plan"]:checked').focus();
    await pg.keyboard.press("ArrowRight");
    assert.equal(await pg.evaluate(() => (document.activeElement as HTMLInputElement).name), "fact-plan");
    await pg.setViewportSize({ width: 390, height: 844 });
    assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await pg.screenshot({ path: path.join(L.CAP, "billing-" + kind + "-" + lang + "-phone.png"), fullPage: true });
    await pg.setViewportSize({ width: 1194, height: 834 });
    await pg.screenshot({ path: path.join(L.CAP, "billing-" + kind + "-" + lang + ".png"), fullPage: true });
    if (kind === "index" && lang === "en") {
      console.log(
        "BILLING_SCREENSHOT=" + (await pg.screenshot({ type: "jpeg", quality: 50, fullPage: true })).toString("base64")
      );
    }
    fake.fail = true;
    await pg.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(pg.locator("#fact-retry")).toBeVisible();
    assert.equal(await pg.locator("#fact-summary").count(), 0);
    fake.fail = false;
    fake.empty = true;
    await pg.click("#fact-retry");
    await expect(pg.locator("#contenido")).toContainText(lang === "en" ? "available" : "disponibles");
    assert.equal(await pg.locator("#fact-review").count(), 0);
    fake.empty = false;
    await pg.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(pg.locator("#fact-summary")).toBeVisible();
    await pg.evaluate(() => {
      LP.nativo = { activo: true };
      location.hash = "#/plan";
    });
    await expect(pg.locator("#plan-refresh")).toBeVisible();
    assert.equal(await pg.locator('a[href="#/plan/billing"]').count(), 0);
    const count = fake.catalog_calls.length;
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await pg.waitForTimeout(200);
    assert.ok(fake.catalog_calls.length === count && (await pg.locator(".facturacion").count()) === 0);
    assert.ok(!fake.cambios.length && !fake.externas.length, JSON.stringify(fake.externas));
    assert.ok(!errors.length, JSON.stringify(errors));
    await ctx.close();
  }
  {
    const fake = new Billing("vendedor");
    const { ctx, pg } = await L.newSession(browser, fake, 'window.LP_IDIOMA_INICIAL="en";');
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await pg.waitForTimeout(200);
    assert.ok(!fake.catalog_calls.length);
    await ctx.close();
  }
  console.log(
    "✓ " +
      kind +
      " " +
      lang +
      ": billing totals, translated preview, keyboard/phone, zero payments/consents/queue writes, native and permissions"
  );
}

const STRIPE_CHECKOUT = "<title>Stripe Checkout (test)</title>";
const STRIPE_BILLING = "<title>Stripe billing (test)</title>";

/** Payments on (simulated): real checkout controls, consent gating, Stripe-only redirects, errors, billing portal and the return notice. */
async function runLive(kind: string, url: string, browser: Browser, lang: string): Promise<void> {
  const language = 'window.LP_IDIOMA_INICIAL="' + lang + '";';
  {
    const fake = new Billing();
    fake.pagos = true;
    fake.month = 9900;
    const { ctx, pg } = await L.newSession(browser, fake, language);
    await pg.route("https://checkout.stripe.com/**", (r) =>
      r.fulfill({ status: 200, contentType: "text/html", body: STRIPE_CHECKOUT })
    );
    await pg.route("https://billing.stripe.com/**", (r) =>
      r.fulfill({ status: 200, contentType: "text/html", body: STRIPE_BILLING })
    );
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    // Return from Stripe: notice, clean URL
    await pg.evaluate(() => {
      location.hash = "#/plan?pago=listo";
    });
    await expect(pg.locator(".toast").first()).toBeVisible();
    await expect(pg.locator(".toast").first()).toContainText(lang === "en" ? "Payment received" : "Pago recibido");
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await expect(pg.locator("#fact-pay")).toBeVisible();
    assert.equal(await pg.locator("#fact-card").count(), 0, "no card fields in Routero");
    assert.equal(await pg.locator(".fact-aviso").count(), 0, "no preview banner and no manage button without billing");
    await pg.click("#fact-pay");
    assert.equal(
      await pg.locator('[data-fact-consent][aria-invalid="true"]').count(),
      3,
      "pay needs the three consents"
    );
    await expect(pg.locator('[data-fact-consent="terminos"]')).toBeFocused();
    await expect(pg.locator("#fact-err")).not.toBeEmpty();
    assert.equal(await pg.locator("[data-fact-consent]:enabled").count(), 3);
    await expect(pg.locator("#fact-summary")).toContainText("99");
    await pg.check('[data-fact-consent="terminos"]');
    await pg.check('[data-fact-consent="privacidad"]');
    await pg.click("#fact-pay");
    await expect(pg.locator('[data-fact-consent="recurrente"]')).toBeFocused();
    assert.equal(
      await pg.locator('[data-fact-consent][aria-invalid="true"]').count(),
      1,
      "only the missing one is marked"
    );
    await pg.check('[data-fact-consent="recurrente"]');
    await expect(pg.locator("#fact-err")).toBeEmpty();
    await pg.check('[name="fact-ciclo"][value="anual"]');
    await expect(pg.locator("#fact-summary")).toContainText("990");
    await expect(pg.locator('[data-fact-card="distribucion"]')).toContainText("990");
    // A plan without a Stripe price: no pay button, contact instead
    await pg.locator('[data-fact-card="esencial"]').click();
    await expect(pg.locator("#fact-summary")).toContainText("routero.support@gmail.com");
    assert.equal(await pg.locator("#fact-pay").count(), 0);
    await pg.locator('[data-fact-card="distribucion"]').click();
    await expect(pg.locator("#fact-pay")).toBeEnabled();
    // Server refuses: message shown, button usable again, no navigation
    fake.fn_status = 409;
    await pg.click("#fact-pay");
    await expect(pg.locator("#fact-err")).toContainText("not enabled");
    await expect(pg.locator("#fact-pay")).toBeEnabled();
    // A non-Stripe URL is never followed
    fake.fn_status = 200;
    fake.fn_url = "https://evil.example/pay";
    await pg.click("#fact-pay");
    await expect(pg.locator("#fact-err")).not.toBeEmpty();
    assert.ok(pg.url().startsWith("file://"));
    fake.fn_url = null;
    await navigatesTo(pg, "https://checkout.stripe.com/**", () => pg.click("#fact-pay"));
    const [fn, body, auth] = fake.fn_calls.at(-1)!;
    assert.ok(fn === "crear-checkout" && auth.startsWith("Bearer "), JSON.stringify(fake.fn_calls.at(-1)));
    assert.deepEqual(body, {
      empresa_id: "e-1",
      plan_id: "distribucion",
      ciclo: "anual",
      asistencia: false,
      consentimiento: { terminos: true, privacidad: true, recurrente: true },
    });
    assert.ok(!fake.cambios.length);
    await ctx.close();
    await ctx.close();
  }
  // New-customer offer: shown only when the (simulated) server says it is available, only for Distribution + Monthly
  {
    const fake = new Billing();
    fake.pagos = true;
    fake.month = 9900;
    fake.oferta = {
      disponible: true,
      oferta_id: "distribucion-2m-69",
      plan_id: "distribucion",
      monto_centavos: 6900,
      meses: 2,
    };
    const { ctx, pg } = await L.newSession(browser, fake, language);
    await pg.route("https://checkout.stripe.com/**", (r) =>
      r.fulfill({ status: 200, contentType: "text/html", body: STRIPE_CHECKOUT })
    );
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await expect(pg.locator("#fact-pay")).toBeVisible();
    assert.ok(fake.oferta_calls.length, JSON.stringify(fake.oferta_calls));
    assert.deepEqual(fake.oferta_calls.at(-1), { p_empresa: "e-1" });
    await expect(pg.locator("#fact-offer")).toBeVisible();
    assert.ok(await pg.locator("#fact-offer").isChecked(), "offer is on by default");
    await expect(pg.locator(".fact-offer")).toContainText("69");
    await expect(pg.locator(".fact-offer")).toContainText("99");
    await expect(pg.locator("#fact-summary")).toContainText("69");
    await pg.locator('[data-fact-card="business"]').click();
    assert.equal(await pg.locator("#fact-offer").count(), 0, "offer is only for Distribution");
    await pg.locator('[data-fact-card="distribucion"]').click();
    await expect(pg.locator("#fact-offer")).toBeVisible();
    await pg.check('[name="fact-ciclo"][value="anual"]');
    assert.equal(await pg.locator("#fact-offer").count(), 0, "offer is only monthly");
    await pg.check('[name="fact-ciclo"][value="mensual"]');
    await expect(pg.locator("#fact-offer")).toBeChecked();
    for (const c of ["terminos", "privacidad", "recurrente"]) await pg.check('[data-fact-consent="' + c + '"]');
    await navigatesTo(pg, "https://checkout.stripe.com/**", () => pg.click("#fact-pay"));
    {
      const [fn, body] = fake.fn_calls.at(-1)!;
      assert.ok(
        fn === "crear-checkout" && body.oferta === "distribucion-2m-69" && body.ciclo === "mensual",
        JSON.stringify(body)
      );
    }
    await pg.goBack();
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await expect(pg.locator("#fact-pay")).toBeVisible();
    await pg.uncheck("#fact-offer");
    for (const c of ["terminos", "privacidad", "recurrente"]) {
      if (!(await pg.locator('[data-fact-consent="' + c + '"]').isChecked()))
        await pg.check('[data-fact-consent="' + c + '"]');
    }
    await navigatesTo(pg, "https://checkout.stripe.com/**", () => pg.click("#fact-pay"));
    assert.ok(!Object.hasOwn(fake.fn_calls.at(-1)![1], "oferta"), JSON.stringify(fake.fn_calls.at(-1)));
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
    await ctx.close();
  }
  // Offer unavailable (server says no) or payments off: nothing shown, nothing asked
  {
    const fake = new Billing();
    fake.pagos = true;
    const { ctx, pg } = await L.newSession(browser, fake, language);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await expect(pg.locator("#fact-pay")).toBeVisible();
    assert.equal(await pg.locator("#fact-offer").count(), 0);
    await ctx.close();
  }
  {
    const fake = new Billing();
    fake.oferta = {
      disponible: true,
      oferta_id: "distribucion-2m-69",
      plan_id: "distribucion",
      monto_centavos: 6900,
      meses: 2,
    };
    const { ctx, pg } = await L.newSession(browser, fake, language);
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await expect(pg.locator("#fact-summary")).toBeVisible();
    assert.ok(
      (await pg.locator("#fact-offer").count()) === 0 && !fake.oferta_calls.length,
      "preview mode never asks for the offer"
    );
    await ctx.close();
  }
  // Billing portal when the company already pays
  {
    const fake = new Billing();
    fake.pagos = true;
    fake.facturacion = true;
    const { ctx, pg } = await L.newSession(browser, fake, language);
    await pg.route("https://billing.stripe.com/**", (r) =>
      r.fulfill({ status: 200, contentType: "text/html", body: STRIPE_BILLING })
    );
    await L.signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan/billing";
    });
    await expect(pg.locator("#fact-portal")).toBeVisible();
    await navigatesTo(pg, "https://billing.stripe.com/**", () => pg.click("#fact-portal"));
    assert.ok(fake.fn_calls.at(-1)![0] === "portal-facturacion");
    assert.deepEqual(fake.fn_calls.at(-1)![1], { empresa_id: "e-1" });
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
    // Same portal straight from My plan (where Stripe Checkout returns), and a server refusal shows its message there
    await pg.goto(url);
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan";
    });
    await expect(pg.locator("#plan-portal")).toBeVisible();
    fake.fn_status = 409;
    const n = fake.fn_calls.length;
    await pg.click("#plan-portal");
    await expect(pg.locator("#plan-portal-err")).toContainText("Online payments are not enabled yet");
    await expect(pg.locator("#plan-portal")).toBeEnabled();
    fake.fn_status = 200;
    await navigatesTo(pg, "https://billing.stripe.com/**", () => pg.click("#plan-portal"));
    assert.ok(fake.fn_calls.at(-1)![0] === "portal-facturacion");
    assert.deepEqual(fake.fn_calls.at(-1)![1], { empresa_id: "e-1" });
    assert.equal(fake.fn_calls.length, n + 2);
    assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
    // Cancel subscription: one tap from My plan to Stripe's cancellation page, with the same look as its neighbour and no question in between
    await pg.goto(url);
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan";
    });
    const cancel = pg.locator("#plan-cancel");
    await expect(cancel).toHaveText(lang === "en" ? "Cancel subscription" : "Cancelar suscripción");
    assert.equal(await cancel.getAttribute("class"), await pg.locator("#plan-portal").getAttribute("class"));
    await navigatesTo(pg, "https://billing.stripe.com/**", () => cancel.click());
    assert.deepEqual(fake.fn_calls.at(-1)![1], { empresa_id: "e-1", accion: "cancelar" });
    // Cancelled in Stripe's portal: My plan says until when the company keeps access (UTC date, in the app's language)
    fake.cancela_en = "2027-01-15T12:00:00+00:00";
    await pg.goto(url);
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/plan";
    });
    await expect(pg.locator("#plan-ends")).toContainText(lang === "en" ? "January 15, 2027" : "15 de enero de 2027");
    await expect(pg.locator("#plan-ends")).toContainText(lang === "en" ? "won't renew" : "no se renovará");
    assert.equal(await pg.locator("#plan-ends").getAttribute("role"), "status");
    assert.equal(await pg.locator("#plan-cancel").count(), 0, "already cancelled: nothing left to cancel");
    await expect(pg.locator("#plan-portal")).toBeVisible();
    fake.estado = "cancelada";
    await pg.click("#plan-refresh");
    await expect(pg.locator("#plan-refresh")).toBeVisible();
    assert.equal(await pg.locator("#plan-ends").count(), 0, "only an active plan shows the end date");
    await ctx.close();
  }
  console.log(
    "✓ " +
      kind +
      " " +
      lang +
      ": live checkout (consents, yearly, plan not online, server refusal, Stripe-only redirect, portal, return notice, new-customer offer)"
  );
}

if (import.meta.main) {
  fs.mkdirSync(L.CAP, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.ROUTERO_CHROME || "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    for (const kind of ["index", "dist"]) {
      for (const lang of ["en", "es"]) {
        const u = "file://" + (kind === "index" ? indexPath() : path.join(L.APP_ROOT, "dist/index.html"));
        await run(kind, u, browser, lang);
        await runLive(kind, u, browser, lang);
      }
    }
  } finally {
    await browser.close();
  }
}
