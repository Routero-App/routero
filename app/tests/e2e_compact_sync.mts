/*
 * tests/e2e_compact_sync.mts — Compact first sync in Chrome (Playwright), with the simulated Supabase of e2e_login.mts:
 * EVERY Supabase call goes to an in-memory fake (never a real Supabase); any other request is blocked and counts as a failure.
 * Data: a generated company (neutral names) with 900 old paid sales, a few old sales that still owe, and 30 recent sales.
 * Usage: node tests/e2e_compact_sync.mts [index|dist]
 * Cases: the owner signs in on a new device → routero_sync_compacto (2 pages) then routero_cambios_desde from the snapshot revision ·
 *        the device has the recent and open sales, the right stock and balances · Reports for an old period and the Sales list show
 *        the "older history" notice, a preset period does not · "Load older history" pages through the history, the notice goes away
 *        and the report counts every sale · fallback: a server without the function (404 PGRST202) gets the full read, no notice ·
 *        sizes of both downloads printed · 0 console errors and 0 requests to other servers.
 */
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const ROOT = L.APP_ROOT;
const CAP = L.CAP;
const ENGLISH = 'window.LP_IDIOMA_INICIAL = "en";';
const OLD = 900,
  OPEN_ONES = 4,
  RECENT = 30,
  DAYS = 90;
const DAY_MS = 86400000;

function u(prefix: string, n: number): string {
  return `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** strftime("%Y-%m-%dT%H:%M:%S.000Z") of a UTC instant in ms (sub-second part dropped). */
function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19) + ".000Z";
}

/** json.dumps of Python for plain data (", " and ": " separators, ASCII only), so the sizes printed match the Python run. */
function pyDumps(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") {
    return JSON.stringify(v).replace(/[\u0080-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  }
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return "[" + v.map(pyDumps).join(", ") + "]";
  return (
    "{" +
    Object.entries(v as Record<string, unknown>)
      .map(([k, x]) => pyDumps(k) + ": " + pyDumps(x))
      .join(", ") +
    "}"
  );
}

type Row = { entidad: string; id: string; revision: number; baja: boolean; fila: L.Json };
type SaleItem = { id: string; creada: number; debe: boolean };

/** The company's current state on the server, as rows with revisions (the same row shape as routero_cambios_desde). */
class FakeData {
  corte: string;
  desde: string;
  filas: Row[] = [];
  V: string;
  C: string;
  ventas: SaleItem[] = [];
  tope: number;

  constructor() {
    const now = Math.floor(Date.now() / 1000) * 1000;
    this.corte = new Date(now - DAYS * DAY_MS).toISOString().slice(0, 10);
    this.desde = this.corte + "T00:00:00.000Z";
    let rev = 0;
    const P = u("b0000000", 1),
      V = u("d0000000", 1),
      C = u("c0000000", 1);
    this.V = V;
    this.C = C;
    const put = (ent: string, id: string, f: L.Json): L.Json => {
      rev += 1;
      f = { ...f, id, revision: rev, version: 1 };
      this.filas.push({ entidad: ent, id, revision: rev, baja: false, fila: f });
      return f;
    };
    put("productos", P, { datos: { nombre: "Sparkling Water", activo: true, categoria: "General" } });
    put("variantes", V, {
      producto_id: P,
      precio_centavos: 1000,
      activo: true,
      datos: { tamano: "12 ct", unidades: 12 },
    });
    put("clientes", C, {
      datos: { nombre: "Corner Store", direccion: "1 Generated Ave", telefono: "555-0100", activo: true },
    });
    put("movimientos", u("6a000000", 1), {
      variante_id: V,
      unidades: 100000,
      tipo: "entrada",
      creado_en: iso(now - 800 * DAY_MS),
      datos: {},
    });
    let n = 0;
    const sale = (days: number, paid: number, total = 3000): void => {
      n += 1;
      const f = now - Math.round(days * DAY_MS + n * 60000);
      const vid = u("e1000000", n);
      put("ventas", vid, {
        cliente_id: C,
        ticket: n,
        total_centavos: total,
        subtotal_centavos: total,
        pagado_centavos: paid,
        estado: "activa",
        creada_en: iso(f),
        datos: {
          fecha: iso(f),
          cliente: { nombre: "Corner Store", direccion: "1 Generated Ave" },
          vendedor: "Owner",
          notas: "",
        },
      });
      put("lineas_venta", u("1a000000", n), {
        venta_id: vid,
        variante_id: V,
        cantidad: 3,
        precio_centavos: 1000,
        precio_lista_centavos: 1000,
        datos: { productoId: P, descripcion: "Sparkling Water 12 ct", unidades: 12 },
      });
      if (paid) {
        put("pagos", u("a3000000", n), {
          venta_id: vid,
          monto_centavos: paid,
          recibo: n,
          estado: "vigente",
          creado_en: iso(f),
          datos: { metodo: "Efectivo", fecha: iso(f) },
        });
      }
      put("movimientos", u("6b000000", n), {
        variante_id: V,
        unidades: -3,
        tipo: "venta",
        venta_id: vid,
        creado_en: iso(f),
        datos: { ticket: n },
      });
      this.ventas.push({ id: vid, creada: f, debe: paid < total });
    };
    for (let i = 0; i < OLD; i++) sale(800 - i * 0.7, 3000);
    for (let i = 0; i < OPEN_ONES; i++) sale(300 - i, 1000);
    for (let i = 0; i < RECENT; i++) sale(RECENT - i, 3000);
    this.tope = rev;
  }

  esViejo(f: Row): boolean {
    const e = f.entidad,
      d = f.fila;
    if (e === "movimientos") return d.creado_en < this.desde;
    if (e === "ventas" || e === "lineas_venta" || e === "pagos") {
      const vid = e === "ventas" ? d.id : d.venta_id;
      const v = this.ventas.find((x) => x.id === vid)!;
      return iso(v.creada) < this.desde && !v.debe;
    }
    return false;
  }

  compacto(a: L.Json): L.Json {
    const mode = a.p_modo;
    // small first-sync pages: the client must page. A smaller p_limite is honored, as the server does (least/greatest 1..2000),
    // so the client's one-row history probe costs one row.
    const lim = Math.min(mode === "inicial" ? 100 : 1000, Math.max(1, Number(a.p_limite) || 1000));
    let rows: Row[];
    if (mode === "inicial") {
      rows = this.filas.filter((f) => !this.esViejo(f) && f.entidad !== "movimientos");
      const moves = this.filas.filter((f) => f.entidad === "movimientos"),
        old = moves.filter((f) => this.esViejo(f)),
        units = (l: Row[]): number => l.reduce((n, f) => n + f.fila.unidades, 0);
      rows.push({
        entidad: "existencias",
        id: this.V,
        revision: this.tope,
        baja: false,
        fila: {
          variante_id: this.V,
          unidades: units(moves),
          cargado: true,
          recientes: moves.length - old.length,
          anteriores: old.length,
          unidades_anteriores: units(old),
          corte: this.corte,
          tope: this.tope,
        },
      });
    } else if (mode === "movimientos") {
      rows = this.filas
        .filter((f) => f.entidad === "movimientos" && !this.esViejo(f))
        .sort((x, y) => (x.fila.creado_en < y.fila.creado_en ? 1 : -1));
    } else {
      rows = this.filas.filter((f) => this.esViejo(f));
    }
    const i = a.p_entidad ? parseInt(a.p_despues || 0) : 0;
    const page = rows.slice(i, i + lim);
    const sig = i + lim < rows.length ? { entidad: "ventas", despues: String(i + lim) } : null; // the fake's cursor: an offset
    return {
      estado: "ok",
      modo: mode,
      tope: this.tope,
      corte: this.corte,
      desde: this.desde,
      momento: iso(Date.now()),
      siguiente: sig,
      cambios: page,
      numeracion: a.p_tope == null ? { ticket_max: this.ventas.length, recibo_max: this.ventas.length } : null,
    };
  }

  cambios(a: L.Json): L.Json {
    const all = this.filas.filter((f) => f.revision > a.p_revision);
    const lim = a.p_limite || 200;
    const page = all.slice(0, lim);
    return {
      estado: "ok",
      revision: all.length > lim ? page.at(-1)!.revision : this.tope,
      hay_mas: all.length > lim,
      cambios: page,
    };
  }
}

/** e2e_login's fake Supabase plus the two read functions. sin_funcion: routero_sync_compacto does not exist (deploy order). */
class FakeCompact extends L.FakeServer {
  datos: FakeData;
  sin_funcion: boolean;
  bytes: Record<string, number> = { routero_sync_compacto: 0, routero_cambios_desde: 0 };

  constructor(
    users: Record<string, L.User>,
    memberships: Record<string, L.Membership[]>,
    data: FakeData,
    without_function = false
  ) {
    super(users, memberships);
    this.datos = data;
    this.sin_funcion = without_function;
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const routePath = req
      .url()
      .replace(/^https:\/\/[^/]+/, "")
      .split("?")[0];
    const fn = routePath.split("/").at(-1)!;
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers())) headers[k.toLowerCase()] = v;
    if (
      req.method() === "POST" &&
      (fn === "routero_sync_compacto" || fn === "routero_cambios_desde") &&
      this.correo_de(headers)
    ) {
      const a = JSON.parse(req.postData() || "{}");
      this.llamadas.push([req.method(), routePath, a, req.url()]);
      if (fn === "routero_sync_compacto" && this.sin_funcion) {
        return route.fulfill({
          status: 404,
          headers: { ...L.CORS, "content-type": "application/json" },
          body: pyDumps({ code: "PGRST202", message: "Could not find the function public.routero_sync_compacto" }),
        });
      }
      const body = pyDumps(fn === "routero_sync_compacto" ? this.datos.compacto(a) : this.datos.cambios(a));
      this.bytes[fn] += body.length;
      return route.fulfill({ status: 200, headers: { ...L.CORS, "content-type": "application/json" }, body: body });
    }
    return super.manejar(route, req);
  }
}

function calls(fake: L.FakeServer, fn: string): L.Json[] {
  return fake.llamadas.filter((c) => c[1].endsWith("/" + fn)).map((c) => c[2]);
}

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string): void => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const users = { "dueno@x.com": { clave: "clave1234", nombre: "Dora Owner" } };
  const data = new FakeData();
  const total = OLD + OPEN_ONES + RECENT;
  let errors: string[] = [];

  // ---- 1) new device, compact first sync ----
  const fake = new FakeCompact(users, { "dueno@x.com": [{ ...M1, rol: "dueno" }] }, data);
  let { ctx, pg, errores: errs } = await L.newSession(nav, fake, ENGLISH);
  await L.signIn(pg, url, "dueno@x.com", "clave1234");
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");
  await pg.waitForFunction(
    () => LP.datos.cola().cursores && (Object.values(LP.datos.cola().cursores)[0] as number) > 0,
    undefined,
    {
      timeout: 15000,
    }
  );
  for (let i = 0; i < 100; i++) {
    // the cursor is set at the hand-over, just before the first incremental request goes out
    if (calls(fake, "routero_cambios_desde").length) break;
    await pg.waitForTimeout(100);
  }
  const comp = calls(fake, "routero_sync_compacto");
  const inc = calls(fake, "routero_cambios_desde");
  assert.ok(
    comp.length >= 2 && comp[0].p_modo === "inicial" && comp[0].p_tope === null && comp[1].p_tope === data.tope,
    JSON.stringify(comp.slice(0, 2))
  );
  assert.ok(inc.length && inc[0].p_revision === data.tope, JSON.stringify(inc.slice(0, 1)));
  const nv = await pg.evaluate(() => LP.datos.ventas().length);
  assert.equal(nv, OPEN_ONES + RECENT, String(nv));
  assert.equal(await pg.evaluate((v) => LP.datos.variante(v).variante.existencias, data.V), 100000 - 3 * total);
  assert.equal(await pg.evaluate((c) => LP.datos.saldoCliente(c), data.C), OPEN_ONES * 2000);
  const bComp = fake.bytes["routero_sync_compacto"] + fake.bytes["routero_cambios_desde"];
  step(
    `New device: routero_sync_compacto (${comp.length} pages) then routero_cambios_desde from the snapshot revision; ${nv} of ${total} sales on the device; stock and balances right`
  );

  // Reports: a preset period has no notice; an old custom range shows it, with the button
  await pg.evaluate(() => {
    location.hash = "#/reportes";
  });
  await pg.waitForSelector("#rep-periodo");
  await pg.selectOption("#rep-periodo", "mesPasado");
  await pg.waitForTimeout(150);
  assert.equal(await pg.locator("#rep-historial [data-historial-aviso]").count(), 0);
  await pg.selectOption("#rep-periodo", "rango");
  await pg.fill("#rep-desde", "2020-01-01");
  await pg.dispatchEvent("#rep-desde", "change");
  await pg.waitForTimeout(150);
  await expect(pg.locator("#rep-historial [data-historial-aviso]")).toBeVisible();
  await expect(pg.locator("#rep-historial [data-historial-aviso]")).toContainText(
    "Older sales, payments and stock changes are not here yet"
  );
  const before = await pg.evaluate(
    () => LP.reportes.calcular({ desde: "2020-01-01", hasta: LP.util.hoy() }).resumen.tickets
  );
  assert.equal(before, OPEN_ONES + RECENT, String(before));
  await pg.screenshot({ path: path.join(CAP, `${name}-sync-compacto-aviso.png`) });
  step(
    "Reports: 'last month' complete with no notice; a range from 2020 shows the 'older history' notice and its button"
  );
  await pg.evaluate(() => {
    location.hash = "#/ventas";
  });
  await pg.waitForSelector("#v-q");
  await expect(pg.locator("[data-historial-aviso] [data-historial-cargar]")).toBeVisible();
  step("The Sales list shows the same notice");
  const notice = "[data-historial-aviso] [data-historial-cargar]";
  for (const [route, sel] of [
    ["#/clientes/" + data.C, "h3"],
    ["#/pagos", "#ph-q"],
    ["#/entregas?fecha=2020-01-01", "#en-fecha"],
    ["#/config/respaldo", "[data-a=exportar]"],
    ["#/inventario/movimientos", "#im-q"],
  ]) {
    await pg.evaluate((h) => {
      location.hash = h;
    }, route);
    await pg.waitForSelector(sel);
    await expect(pg.locator(notice)).toBeVisible();
  }
  await expect(pg.locator("#im-tabla tbody tr").first()).toContainText("Sale");
  await expect(pg.locator("#im-carga")).toBeEmpty();
  const moves = (): L.Json[] => calls(fake, "routero_sync_compacto").filter((c) => c.p_modo === "movimientos");
  assert.equal(moves().length, 1, "asked when the list opened, not before");
  assert.equal(await pg.evaluate(() => LP.datos.movimientos().length), RECENT + 1, "the recent ones and the balance");
  await pg.selectOption("#im-f [data-f=tipo]", "saldo");
  await expect(pg.locator("#im-tabla tbody tr")).toHaveCount(1);
  await expect(pg.locator("#im-tabla")).toContainText("Opening balance");
  await pg.selectOption("#im-f [data-f=tipo]", "");
  await pg.evaluate(() => {
    location.hash = "#/entregas?fecha=" + LP.util.hoy();
  });
  await pg.waitForSelector("#en-fecha");
  await pg.waitForTimeout(100);
  assert.equal(await pg.locator("[data-historial-aviso]").count(), 0, "today's deliveries are complete: no notice");
  step(
    "Customer detail, Payments, Deliveries of an old day, Backup and Inventory movements show the notice (with an 'Opening balance' row); today's Deliveries do not"
  );

  // load the older history from the button (on the Sales list)
  await pg.evaluate(() => {
    location.hash = "#/ventas";
  });
  await pg.waitForSelector("#v-q");
  await pg.click("[data-historial-aviso] [data-historial-cargar]");
  await pg.waitForFunction(() => !LP.syncEntidad.historial(), undefined, { timeout: 20000 });
  await pg.waitForFunction(() => !document.querySelector("[data-historial-aviso]"), undefined, { timeout: 5000 });
  assert.equal(await pg.evaluate(() => LP.datos.ventas().length), total);
  assert.equal(
    await pg.evaluate((v) => LP.datos.variante(v).variante.existencias, data.V),
    100000 - 3 * total,
    "stock unchanged by the history"
  );
  assert.equal(await pg.evaluate(() => LP.datos.movimientos().filter((m: L.Json) => m.tipo === "saldo").length), 0);
  const his = calls(fake, "routero_sync_compacto").filter((c) => c.p_modo === "historial");
  assert.ok(
    his.length >= 2 && his.every((c) => c.p_tope === data.tope && c.p_corte === data.corte),
    JSON.stringify(his.slice(0, 2))
  );
  await pg.evaluate(() => {
    location.hash = "#/reportes";
  });
  await pg.waitForSelector("#rep-periodo");
  assert.equal(
    await pg.evaluate(() => LP.reportes.calcular({ desde: "2020-01-01", hasta: LP.util.hoy() }).resumen.tickets),
    total
  );
  step(
    `'Load older history': ${his.length} history pages, the notice goes away, all ${total} sales on the device, stock unchanged, the report counts them all`
  );
  errors = errors.concat(errs);
  let external = [...fake.externas];
  await ctx.close();

  // ---- 2) no second path: the server does not have the function (404 PGRST202) ----
  const falso2 = new FakeCompact(users, { "dueno@x.com": [{ ...M1, rol: "dueno" }] }, data, true);
  ({ ctx, pg, errores: errs } = await L.newSession(nav, falso2, ENGLISH));
  await L.signIn(pg, url, "dueno@x.com", "clave1234");
  await pg.waitForFunction(
    () => document.body.classList.contains("listo") || /error|could not/i.test(document.body.innerText),
    null,
    {
      timeout: 20000,
    }
  );
  await pg.waitForTimeout(1500);
  assert.ok(calls(falso2, "routero_sync_compacto").length >= 1, "the compact first sync was asked");
  assert.equal(calls(falso2, "routero_cambios_desde").length, 0, "no second path: the full read is never tried");
  assert.equal(await pg.evaluate(() => LP.datos.ventas().length), 0, "no sale arrived through any other path");
  step("Server without routero_sync_compacto (404 PGRST202): no full read as a second path, no sale on the device");
  // the size of the full read, for the comparison (computed from the same rows, 200 per page like the client)
  let bFull = 0;
  for (let rev = 0; ;) {
    const r = data.cambios({ p_revision: rev, p_limite: 200 });
    bFull += pyDumps(r).length;
    if (!r["hay_mas"]) break;
    rev = r["revision"] as number;
  }
  step(
    `Download size: compact first sync ${Math.floor(bComp / 1024)} KB vs full read ${Math.floor(bFull / 1024)} KB (${((100.0 * bComp) / bFull).toFixed(0)}%)`
  );
  assert.ok(bComp * 4 < bFull);
  errors = errors.concat(errs);
  external = external.concat(falso2.externas);
  await ctx.close();

  assert.ok(!external.length, "requests outside the fake server: " + JSON.stringify(external.slice(0, 5)));
  errors = errors.filter((e) => !e.includes("404")); // the browser logs the simulated 404 of the missing function
  assert.ok(!errors.length, "Console errors: " + JSON.stringify(errors.slice(0, 5)));
  step("0 console errors, 0 requests to other servers");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const which = args.length ? args : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const c of which) {
    console.log(`\n== compact sync: ${routes[c]} ==`);
    try {
      await run(c, "file://" + routes[c], nav);
      console.log("  OK");
    } catch (e) {
      failures += 1;
      console.log(`  FAIL: ${e instanceof Error ? e.message : String(e)}`);
      console.error(e);
    }
  }
  await nav.close();
  console.log("\n" + (!failures ? "ALL GREEN" : `${failures} with failures`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
