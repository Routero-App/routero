/*
  tests/e2e_network_cut.mts — The connection drops in the middle of saving a sale (Playwright + Chrome).
  Every call to Supabase is answered by a fake server; nothing leaves the machine.
  Usage: node tests/e2e_network_cut.mts [index|dist]
  Cases:
   - the request never gets to the server: the sale stays, the app says it isn't sent, and it goes out once when the connection returns
   - the server saves the sale but its answer is lost: the same operation is sent again and there is still ONE sale
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";
import * as S from "./e2e_price_without_list.mts";
import { chooseMethod } from "./pos_help.mts";

declare const LP: any; // page global of the app

type Cut = "none" | "request" | "answer";

/** A server that saves each operation once, like the real one, and can lose the request or only its answer. */
class CutServer extends S.FakePriceServer {
  cut: Cut = "none";
  saved: Record<string, string> = {};
  attempts: string[] = [];

  override async manejar(route: Route, req: Request): Promise<void> {
    const isRpc = req.method() !== "OPTIONS" && req.url().includes("/rest/v1/rpc/");
    if (!isRpc) return super.manejar(route, req);
    if (!req.url().endsWith("/routero_venta_confirmar"))
      return this.cut === "none" ? super.manejar(route, req) : route.abort("internetdisconnected");
    const op = JSON.parse(req.postData() || "{}")["p_op"] as string;
    this.attempts.push(op);
    if (this.cut === "request") return route.abort("internetdisconnected");
    if (!this.saved[op]) {
      const sale = JSON.parse(req.postData() || "{}")["p_venta"];
      await this.confirmar_venta(sale, "dueno@x.com", async (d) => {
        this.saved[op] = JSON.stringify(d);
      });
    }
    if (this.cut === "answer") return route.abort("connectionreset");
    return route.fulfill({
      status: 200,
      headers: { ...L.CORS, "content-type": "application/json" },
      body: this.saved[op],
    });
  }
  sales(): number {
    return this.filas.filter((f) => f["entidad"] === "ventas").length;
  }
}

async function run(url: string, nav: Browser): Promise<void> {
  const base = S.server();
  for (const cut of ["request", "answer"] as const) {
    const fake = new CutServer(base.usuarios, base.membresias);
    const { ctx, pg, errores: errors } = await S.enter(nav, fake, url, "dueno@x.com", "en");
    await pg.evaluate((c) => {
      location.hash = "#/pos/nueva?cliente=" + c;
    }, S.C1);
    await pg.waitForSelector("#pos-resultados");
    await S.choose(pg, "Con lista");
    await pg.fill("#sv-cajas", "3");
    await pg.click("#sv-agregar");
    await pg.waitForSelector("#pos-lineas .lt-fila[data-i]");
    await chooseMethod(pg, "Efectivo");

    fake.cut = cut;
    await pg.click("#pos-cobrar");
    await pg.waitForSelector(".modal .recibo, .modal .r");
    await expect.poll(() => fake.attempts.length).toBeGreaterThan(0);
    await ctx.setOffline(true);
    await pg.locator(".modal .modal-pie button", { hasText: /^Close$/ }).click();
    await pg.waitForSelector(".modal", { state: "detached" });
    await expect(pg.locator("#sync-chip")).toContainText("1", { timeout: 20000 });
    await expect(
      pg.locator(".aviso-caja.aviso", { hasText: /^Provisional ticket/ }),
      "the sale says its ticket number isn't final"
    ).toHaveCount(1);
    assert.equal(fake.sales(), cut === "answer" ? 1 : 0, "what the server has at this point");
    const chip = await pg.locator("#sync-chip").innerText();
    console.log(`  ${cut} lost: the sale stays on the screen and the indicator says “${chip}”`);

    fake.cut = "none";
    await ctx.setOffline(false); // the browser's own "online" event has to be enough
    await pg.waitForFunction(() => LP.datos.cola().ops.length === 0, null, { timeout: 60000 });
    const own = await pg.evaluate(() =>
      LP.datos
        .ventas()
        .filter((v: any) => v.tipo === "venta" && !v.demo)
        .map((v: any) => ({
          ticket: v.ticket,
          provisional: !!v.ticketProvisional,
          total: v.total,
          lines: v.lineas.length,
        }))
    );
    assert.deepEqual(own, [{ ticket: 1, provisional: false, total: 3000, lines: 1 }], "one sale on the device");
    assert.equal(fake.sales(), 1, "one sale on the server");
    assert.equal(new Set(fake.attempts).size, 1, "every attempt was the same operation");
    assert.ok(fake.attempts.length >= 2, "it was sent again");
    console.log(`  ${cut} lost: back online, ${fake.attempts.length} attempts, one sale with its final ticket`);
    const own_errors = errors.filter((e) => !/Failed to load resource/.test(e)); // the cuts themselves
    assert.deepEqual(own_errors, []);
    await ctx.close();
  }
}

const which = process.argv.length > 2 ? process.argv.slice(2) : ["index", "dist"];
const routes: Record<string, string> = { index: indexPath(), dist: path.join(L.APP_ROOT, "dist", "index.html") };
const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
let failures = 0;
for (const c of which) {
  console.log(`\n== network cut during a sale: ${c} ==`);
  try {
    await run("file://" + routes[c], nav);
    console.log("  OK");
  } catch (e) {
    failures += 1;
    console.log(e instanceof Error ? e.stack : e);
  }
}
await nav.close();
process.exit(failures ? 1 : 0);
