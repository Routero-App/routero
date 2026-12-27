/*
  tests/e2e_screen_error.mts — An error in the app's own code is told to the person, who can write to support with it
  (js/11-screen-error.js). Playwright + Google Chrome, sample data only.
  Usage: node tests/e2e_screen_error.mts
*/
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { INDEX_ROOT, indexPath } from "./helper_page.mts";

declare const LP: any; // page global of the app

let steps = 0;
function step(t: string): void {
  steps += 1;
  console.log(`  ${String(steps).padStart(2)}. ${t}`);
}
const NOTICE = "#toasts [data-grupo=error-pantalla]";

/** What the email would say, read from its link. */
function email(url: string): { to: string; subject: string; body: string } {
  const u = new URL(url);
  return { to: u.pathname, subject: u.searchParams.get("subject") || "", body: u.searchParams.get("body") || "" };
}

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

async function main(): Promise<void> {
  indexPath(); // renders the page if it is missing or old
  // Over http: opened as a file, Chrome hides what failed in every script
  const server = http.createServer((q, r) => {
    const name = new URL(q.url!, "http://x").pathname;
    const file = path.join(INDEX_ROOT, name === "/" ? "index.html" : name);
    if (!fs.existsSync(file)) return void r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" }).end(
      fs.readFileSync(file)
    );
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as any).port}/`;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const open = async (lang: string): Promise<{ pg: Page; asked: string[] }> => {
    const ctx = await nav.newContext({ viewport: { width: 375, height: 812 } });
    await ctx.addInitScript(
      `window.LP_SEMILLA_EJEMPLO = 4242; window.LP_IDIOMA_INICIAL = '${lang}'; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true; window.LP_SIN_LOGIN = true;`
    );
    const pg = await ctx.newPage();
    const asked: string[] = [];
    pg.on("request", (r) => {
      if (/^https?:/.test(r.url()) && !(r.method() === "GET" && r.url().startsWith(base))) asked.push(r.url());
    });
    await pg.goto(base);
    pg.setDefaultTimeout(8000);
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => LP.datos.cargarDemo());
    return { pg, asked };
  };
  /** Breaks a function of the app from inside its own code: the screens call LP.util.dinero to write every amount. */
  const breakMoney = (pg: Page) =>
    pg.evaluate(() => {
      LP.util.dinero = () => {
        throw new TypeError("made-up failure");
      };
    });

  let { pg, asked } = await open("en");
  // Save calls possibleDuplicates: broken, the form's own handler fails the way a mistake in the code would
  await pg.evaluate(() => {
    location.hash = "#/clientes/" + LP.datos.clientes()[1].id + "/editar";
    LP.datos.possibleDuplicates = null;
  });
  await pg.waitForSelector("#cf-guardar");
  await pg.fill("[name=telefono]", "215-555-0142");
  const tap = () => pg.click("#cf-guardar");
  await tap();
  await pg.waitForSelector(NOTICE);
  assert.match((await pg.textContent(NOTICE + " .toast-texto")) || "", /last change was saved/);
  assert.equal(await pg.getAttribute(NOTICE, "role"), "alert");
  const box = (await pg.locator(NOTICE).boundingBox())!;
  assert.ok(box.x >= 0 && box.x + box.width <= 375, "the notice fits on a phone");
  assert.ok(box.height < 140, `the notice covers ${box.height} px of a phone`);
  step("an error while answering a tap is told and fits on a phone");

  await pg.click(NOTICE + " .toast-cerrar");
  await pg.waitForSelector(NOTICE, { state: "detached" });
  await tap();
  await pg.waitForTimeout(200);
  assert.equal(await pg.locator(NOTICE).count(), 0);
  step("the same error again doesn't come back after closing it");

  await pg.evaluate(() => {
    const foreign = new TypeError("from an extension");
    foreign.stack = "TypeError: x\n    at chrome-extension://abc/content.js:1:1";
    window.dispatchEvent(new ErrorEvent("error", { error: foreign }));
    window.dispatchEvent(new ErrorEvent("error", { message: "Script error." }));
    const here = new URL("js/x.js:1:1", location.origin + "/").href;
    for (const [type, message] of [
      [TypeError, "Failed to fetch"],
      [Error, "the server said no"],
    ] as const) {
      const reason = new type(message);
      reason.stack = `${message}\n    at f (${here})`;
      window.dispatchEvent(new PromiseRejectionEvent("unhandledrejection", { promise: Promise.resolve(), reason }));
    }
  });
  await pg.waitForTimeout(200);
  assert.equal(await pg.locator(NOTICE).count(), 0);
  step("extensions, other sites' scripts and a lost connection are not announced");

  await pg.evaluate(() => {
    const reason = new TypeError("late failure");
    reason.stack = `x\n    at f (${location.origin}/js/late.js:7:9)`;
    window.dispatchEvent(new PromiseRejectionEvent("unhandledrejection", { promise: Promise.resolve(), reason }));
  });
  await pg.waitForSelector(NOTICE);
  step("a mistake in code that runs later is told too");

  const id = await pg.evaluate(() => LP.datos.clientes()[1].id);
  await breakMoney(pg);
  await pg.evaluate((c) => {
    location.hash = "#/clientes/" + c + "?q=secret-search";
  }, id);
  const link = pg.locator("#contenido [role=alert] a");
  await link.waitFor();
  const m = email((await link.getAttribute("href"))!);
  assert.equal(m.to, "routero.support@gmail.com");
  assert.equal(m.subject, "Something failed in Routero");
  assert.match(m.body, /Screen: clientes\r\n/);
  assert.match(m.body, /Error: TypeError: made-up failure\r\n/);
  assert.match(m.body, /Where: \S+:\d+:\d+/);
  for (const secret of [id, "secret-search", base])
    assert.ok(!m.body.includes(secret), `the email carries "${secret}"`);
  step(
    "a screen that can't be drawn offers the email: screen, error and place in the code, no customer and no address"
  );

  assert.deepEqual(asked, [], "nothing is sent by itself");
  step("nothing left the device by itself");

  ({ pg, asked } = await open("es"));
  await breakMoney(pg);
  await pg.evaluate(() => {
    location.hash = "#/ventas";
  });
  await pg.waitForSelector("#contenido [role=alert] a");
  assert.equal(await pg.textContent("#contenido [role=alert] a"), "Escribir a soporte");
  assert.match(
    email((await pg.getAttribute("#contenido [role=alert] a", "href"))!).body,
    /^¿Qué estaba haciendo cuando falló\?/
  );
  step("in Spanish too");

  await nav.close();
  server.close();
  console.log(`\n✓ e2e_screen_error: ${steps} steps`);
}
main().catch((e) => {
  console.error("✗ " + (e.stack || e));
  process.exit(1);
});
