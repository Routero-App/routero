/*
  app/herramientas/measure-screens.mts — How long the daily work takes for one person: the real app in Chrome, on the real SQL functions of a
  throwaway local PostgreSQL seeded by supabase/tests/load (steps 1 and 2 of its README). A tool, not a test: it prints numbers.

  Usage (from the repository root):
      PGURL='postgresql://postgres@/carga?host=/tmp/pg3&port=5435' node app/herramientas/measure-screens.mts [--company M1] [--role dueno] [--runs 3]

  Every request waits 120 ms more, the round trip of a phone; the processor is 4 times slower. Half the products have a photo.
  "ready" = from the tap to the screen painted. It refuses any database that is not local.
*/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chromium, type CDPSession, type Page, type Request, type Route } from "playwright";
import { indexPath } from "../tests/helper_page.mts";
import * as L from "../tests/e2e_login.mts";

declare const LP: any; // page global of the app

const { Conn, parseUrl } = createRequire(import.meta.url)("../../supabase/tests/load/pgwire.js");
const option = (name: string, or: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : or;
};
const COMPANY = option("--company", "M1"),
  ROLE = option("--role", "dueno"),
  RUNS = Number(option("--runs", "3")),
  NETWORK_MS = 120;
const target = parseUrl(process.env.PGURL ?? "");
assert.ok(/^\/|^localhost$|^127\.0\.0\.1$/.test(target.host), "PGURL must be a local throwaway database");
const q = (v: string) => "'" + v.replaceAll("'", "''") + "'";
const db = new Conn(target);
await db.connect();
async function sql(text: string): Promise<string[][]> {
  const r = await db.query(text);
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
  return r.rows;
}

const [[company, person]] = await sql(
  `select p.empresa_id, p.usuario_id from carga.personas p join carga.empresas e using (empresa_id)
   where e.etiqueta = ${q(COMPANY)} and p.rol = ${q(ROLE)} order by p.n limit 1`
);
const types: Record<string, Record<string, string>> = {};
for (const [name, args] of await sql(
  `select p.proname, json_object_agg(a.n, format_type(a.t, null)) from pg_proc p, unnest(p.proargnames, p.proargtypes::oid[]) a(n, t)
   where p.pronamespace = 'public'::regnamespace and p.proname like 'routero_%' and a.n is not null and a.t is not null group by p.oid, p.proname`
))
  types[name] = JSON.parse(args);

const EMAIL = "person@example.com";
const PHOTO = Buffer.concat([
  Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64"),
  Buffer.alloc(12_000),
]);
type Request_ = { name: string; server: number };
let requests: Request_[] = [];

class RealDatabase extends L.FakeServer {
  sesion(email: string): L.Json {
    const s = super.sesion(email);
    const [head, , sign] = s.access_token.split(".");
    s.access_token = [
      head,
      L.b64({ sub: person, email, aud: "authenticated", role: "authenticated", exp: s.expires_at }),
      sign,
    ].join(".");
    s.user.id = person;
    return s;
  }
  async manejar(route: Route, req: Request): Promise<void> {
    const at = new URL(req.url()).pathname;
    if (req.method() === "OPTIONS" || at.startsWith("/auth/")) return super.manejar(route, req);
    await new Promise((ok) => setTimeout(ok, NETWORK_MS));
    if (at.startsWith("/storage/")) {
      requests.push({ name: "photo", server: 0 });
      return route.fulfill({ status: 200, headers: { ...L.CORS, "content-type": "image/webp" }, body: PHOTO });
    }
    const fn = at.split("/").at(-1)!;
    if (fn.startsWith("routero_legal")) return super.manejar(route, req);
    const args = Object.entries((req.postDataJSON() ?? {}) as Record<string, L.Json>).map(([k, v]) => {
      const type = types[fn][k];
      const text =
        v === null
          ? "null"
          : Array.isArray(v) && type !== "jsonb"
            ? `{${v.join(",")}}`
            : typeof v === "object"
              ? JSON.stringify(v)
              : String(v);
      return `${k} => ${v === null ? "null" : q(text)}::${type}`;
    });
    const claims = JSON.stringify({ sub: person, role: "authenticated", session_id: person, email: EMAIL });
    const t0 = performance.now();
    const r = await db.query(
      `begin; set local role authenticated; select set_config('request.jwt.claims', ${q(claims)}, true) is null; select (public.${fn}(${args.join(", ")}))::text; commit;`
    );
    if (r.error) await db.query("rollback");
    requests.push({ name: fn.replace("routero_", ""), server: performance.now() - t0 });
    const body = r.error
      ? JSON.stringify({ code: r.error.code, message: r.error.message })
      : (r.rows.at(-1)[0] ?? "null");
    return route.fulfill({
      status: r.error ? 400 : 200,
      headers: { ...L.CORS, "content-type": "application/json" },
      body,
    });
  }
}

const url = "file://" + indexPath();
const times: Record<string, { ms: number; block: number; requests: Request_[] }[]> = {};
const median = (n: number[]) => [...n].sort((a, b) => a - b)[Math.floor(n.length / 2)];

/** Runs `act` in the page and waits for the frame that shows its result. `block` = longest time the screen did not answer. */
async function time(pg: Page, name: string, act: string, settle = 700): Promise<void> {
  requests = [];
  const r = await pg.evaluate(async (code) => {
    let block = 0;
    const seen = new PerformanceObserver((l) => l.getEntries().forEach((e) => (block = Math.max(block, e.duration))));
    seen.observe({ type: "longtask" });
    const frame = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));
    const t0 = performance.now();
    await new Function("return (async()=>{" + code + "})()")();
    await frame();
    await frame();
    const ms = performance.now() - t0;
    await new Promise((ok) => setTimeout(ok, 60));
    seen.takeRecords().forEach((e) => (block = Math.max(block, e.duration)));
    return { ms, block };
  }, act);
  await pg.waitForTimeout(settle);
  (times[name] ??= []).push({ ...r, requests });
}
/** With --profile, the functions that took longest while `run` worked (own time). */
async function profile(cdp: CDPSession, name: string, run: () => Promise<void>): Promise<void> {
  if (!process.argv.includes("--profile")) return run();
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.start");
  await run();
  const { profile: p } = await cdp.send("Profiler.stop");
  const own = new Map<number, number>();
  p.samples!.forEach((id, i) => own.set(id, (own.get(id) ?? 0) + p.timeDeltas![i] / 1000));
  const total: Record<string, number> = {};
  for (const n of p.nodes) {
    const f = n.callFrame,
      key = `${f.functionName || "(anonymous)"} ${f.url.split("/").at(-1)}:${f.lineNumber + 1}`;
    total[key] = (total[key] ?? 0) + (own.get(n.id) ?? 0);
  }
  console.log(`\n${name}`);
  Object.entries(total)
    .filter(([k]) => !k.startsWith("(idle)") && !k.startsWith("(program)"))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .forEach(([k, ms]) => console.log(`  ${String(Math.round(ms)).padStart(6)} ms  ${k}`));
}
const go = (route: string, ready = "#contenido > *") =>
  `location.hash="#/${route}"; await new Promise(ok=>addEventListener("hashchange",()=>setTimeout(ok,0),{once:true}));` +
  `while(!document.querySelector(${JSON.stringify(ready)})) await new Promise(requestAnimationFrame);`;
const type = (field: string, text: string) =>
  `const i=document.querySelector(${JSON.stringify(field)}); i.value=${JSON.stringify(text)}; i.dispatchEvent(new Event("input",{bubbles:true}));` +
  `await new Promise(ok=>setTimeout(ok,125));`;

const nav = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--allow-file-access-from-files"],
});
await sql(
  `insert into storage.objects (bucket_id, name) select 'routero-fotos', empresa_id || '/productos/' || id || '/' || id || '.webp'
   from public.productos where empresa_id = ${q(company)} on conflict do nothing`
);
await sql(
  `update public.productos set datos = datos || jsonb_build_object('foto', 'storage:' || empresa_id || '/productos/' || id || '/' || id || '.webp')
   where empresa_id = ${q(company)} and hashtext(id::text) % 2 = 0`
);
try {
  for (let run = 0; run < RUNS; run++) {
    const server = new RealDatabase({ [EMAIL]: { clave: "sample-pass-1234", nombre: "Alex" } }, {});
    const { ctx, pg, errores } = await L.newSession(nav, server, 'window.LP_IDIOMA_INICIAL = "en";');
    const cdp = await ctx.newCDPSession(pg);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    requests = [];
    await L.signIn(pg, url, EMAIL, "sample-pass-1234");
    const t0 = performance.now();
    await profile(cdp, "sign in", async () => {
      await pg.waitForFunction(
        () => document.body.classList.contains("listo") && document.querySelector("#contenido > *"),
        null,
        { timeout: 60000 }
      );
    });
    (times["sign in → first screen"] ??= []).push({ ms: performance.now() - t0, block: 0, requests });
    await pg.waitForTimeout(1500);
    // a driver has one screen, the route, and it is the first one
    if (ROLE !== "chofer") {
      for (const [name, route, ready] of [
        ["point of sale", "pos"],
        ["sales", "ventas"],
        ["customers", "clientes"],
        ["catalog", "catalogo"],
        ["inventory", "inventario"],
        ["stock movements, first rows", "inventario/movimientos", "#im-tabla tbody tr"],
        ["deliveries", "entregas"],
        ["payments", "pagos"],
        ["reports", "reportes"],
        ["home", "inicio"],
      ]) {
        if (ready && !(await pg.evaluate(() => LP.permisos.puede("ver:inventario")))) continue; // its rows would never come
        await profile(cdp, name, () => time(pg, name, go(route, ready), 900));
      }
      await pg.evaluate(() => (location.hash = "#/pos"));
      await pg.waitForSelector("#pos-resultados .renglon-var");
      await pg.waitForTimeout(900);
      const field = await pg.evaluate(() => {
        const e = document
          .querySelector<HTMLInputElement>("#pos-resultados")!
          .closest("#contenido")!
          .querySelector<HTMLInputElement>("input[type=search], #li-q");
        return e?.id ?? "";
      });
      if (field) await time(pg, "search a product in the POS", type("#" + field, "Product 7"));
      await time(
        pg,
        "save a sale (LP.datos.guardarVenta)",
        `const D=LP.datos, v=D.productos().flatMap(p=>p.variantes.map(x=>[p,x])).slice(0,5), c=D.clientes().filter(c=>c.id!=="CL-0000")[0];
         window.__sale = v.length; D.guardarVenta && (window.__r = D.guardarVenta({ tipo:"venta", clienteId:c.id, lineas:v.map(([p,x])=>({productoId:p.id,varianteId:x.id,cantidad:2,precio:x.precio||100,descripcion:p.nombre})) }));`,
        2500
      );
    }
    if (run === 0 && errores.length) console.log("page errors:", errores.slice(0, 4));
    await ctx.close();
  }
} finally {
  await nav.close();
  db.sock.destroy();
}
console.log(`\ncompany ${COMPANY}, ${ROLE}, median of ${RUNS}`);
for (const [name, runs] of Object.entries(times)) {
  const list = runs.at(-1)!.requests;
  const by = Object.entries(Object.groupBy(list, (r) => r.name)).map(
    ([k, v]) => `${v!.length}×${k} ${Math.round(v!.reduce((s, r) => s + r.server, 0))} ms`
  );
  console.log(
    `${name.padEnd(38)} ready ${String(Math.round(median(runs.map((r) => r.ms)))).padStart(5)} ms | longest freeze ${String(Math.round(median(runs.map((r) => r.block)))).padStart(4)} ms | ${by.join(", ")}`
  );
}
