/* Legal acceptance flows with a fake Supabase; the real backend is never used. */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const ROOT = L.APP_ROOT;
const CAP = path.join(ROOT, "tests", "screenshots");
fs.mkdirSync(CAP, { recursive: true });

type Segmento = { texto: string; formato: "normal" | "negrita" | "cursiva" };
type Bloque =
  | { tipo: "titulo"; nivel: 1 | 2 | 3; linea: Segmento[] }
  | { tipo: "parrafo"; lineas: Segmento[][] }
  | { tipo: "lista"; items: Segmento[][] };
type Doc = { id: string; titulo: string; sha256: string; bloques: Bloque[] };

/** Invented versions that enable the positive path in memory only. */
function fixtureDocs(): Record<string, Doc> {
  const out: Record<string, Doc> = {};
  for (const [key, title] of [
    ["terminos", "Términos de prueba"],
    ["privacidad", "Privacidad de prueba"],
    ["cookies", "Cookies de prueba"],
    ["reembolsos", "Reembolsos de prueba"],
  ]) {
    const raw = Buffer.from("Routero e2e fixture final " + key, "utf-8");
    out[key] = {
      id: "e2e-final-" + key,
      titulo: title,
      sha256: crypto.createHash("sha256").update(raw).digest("hex"),
      bloques: [
        { tipo: "titulo", nivel: 1, linea: [{ texto: title, formato: "normal" }] },
        {
          tipo: "parrafo",
          lineas: [
            [
              { texto: "Documento ", formato: "normal" },
              { texto: "ficticio", formato: "negrita" },
              { texto: " para e2e <b>no es marcado</b>.", formato: "normal" },
            ],
          ],
        },
        {
          tipo: "lista",
          items: [[{ texto: "Primera viñeta", formato: "normal" }], [{ texto: "Segunda", formato: "cursiva" }]],
        },
      ],
    };
  }
  return out;
}

const DOCS = fixtureDocs();

/** Extends the login fake only with legal endpoints and their evidence. */
class FalsoLegal extends L.FakeServer {
  eventos_legales: L.Json[] = [];
  vigentes = new Set<string>(); // emails with a current acceptance (simulates the server's legal_aceptaciones)

  vigente(email: string): boolean {
    return this.vigentes.has(email) || this.eventos_legales.some((e) => e.correo_auth === email);
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const routePath = req
      .url()
      .replace(/^https?:\/\/[^/]+/, "")
      .split("?")[0];
    const fn = routePath.slice(routePath.lastIndexOf("/") + 1);
    if (routePath.startsWith("/rest/v1/rpc/routero_legal_")) {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers())) headers[k.toLowerCase()] = v;
      let body: L.Json = {};
      try {
        body = JSON.parse(req.postData() || "{}");
      } catch {
        // same as Python: an invalid body is treated as empty
      }
      this.llamadas.push([req.method(), routePath, body, req.url()]);
      const email = this.correo_de(headers);
      const ok = (data: L.Json, st = 200) =>
        route.fulfill({
          status: st,
          headers: { ...L.CORS, "content-type": "application/json" },
          body: JSON.stringify(data),
        });
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
      if (!email) return ok({ code: "42501", message: "authenticated session required" }, 401);
      if (fn === "routero_legal_estado") {
        return ok({
          usuario_id: L.uid(email),
          habilitado: true,
          vigente: this.vigente(email),
          terminos_id: DOCS.terminos.id,
          privacidad_id: DOCS.privacidad.id,
          cookies_id: DOCS.cookies.id,
          reembolsos_id: DOCS.reembolsos.id,
        });
      }
      if (fn === "routero_legal_aceptar") {
        if (body.p_usuario_esperado !== L.uid(email))
          return ok({ code: "22023", message: "expected user mismatch" }, 400);
        this.eventos_legales.push({ correo_auth: email, ...body });
        return ok({ id: body.p_evento, fecha_servidor: "2026-11-19T20:00:00Z", registrado: true });
      }
      return ok({ code: "42883", message: "function does not exist" }, 404);
    }
    return super.manejar(route, req);
  }
}

function docsScriptEnd(): string {
  return (
    "window.LP_SIN_LEGAL=false; window.LP.LEGALES.config.publicado=true; window.LP.LEGALES.documentos=" +
    JSON.stringify(DOCS) +
    ";"
  );
}

async function fakeAndPage(
  nav: Browser,
  users?: Record<string, L.User>,
  memberships?: Record<string, L.Membership[]>,
  _end = false
): Promise<{ fake: FalsoLegal; ctx: BrowserContext; pg: Page; errors: string[] }> {
  users = users || { "dueno@x.com": { clave: "clave1234", nombre: "" } };
  memberships = memberships || {
    "dueno@x.com": [{ empresa_id: "e-1", empresa: "Empresa Uno", rol: "dueno", marca: { nombre: "Empresa Uno" } }],
  };
  const fake = new FalsoLegal(users, memberships);
  const { ctx, pg } = await L.newSession(nav, fake, "window.LP_SIN_LEGAL=false;");
  const errors: string[] = [];
  pg.on("pageerror", (e) => errors.push(String(e)));
  return { fake, ctx, pg, errors };
}

async function activate(pg: Page): Promise<void> {
  await pg.evaluate(docsScriptEnd());
}

async function enter(pg: Page, email = "dueno@x.com"): Promise<void> {
  assert.ok((await pg.locator("#login .legal-casillas").count()) === 0, "signing in asks for no checkboxes");
  await pg.fill("#lg-correo", email);
  await pg.fill("#lg-clave", "clave1234");
  await pg.click("#lg-entrar");
}

async function createForm(pg: Page): Promise<void> {
  await pg.click("#lg-crear");
  await pg.waitForSelector("#lg-crear-ok");
  await pg.fill("#lg-correo", "alta@x.com");
}

/** Python's dict.get(key, default). */
function get(o: L.Json, k: string, def: L.Json): L.Json {
  return o && Object.hasOwn(o, k) ? o[k] : def;
}

async function testDraftBlocks(nav: Browser, url: string): Promise<void> {
  const { fake, ctx, pg, errors } = await fakeAndPage(nav);
  await pg.goto(url);
  await pg.waitForSelector("#lg-crear");
  // Draft documents even if legal/config.json is already published: a draft is never accepted.
  await pg.evaluate("window.LP.LEGALES.config.publicado=false");
  await createForm(pg);
  assert.equal(await pg.locator("#login input:not([type=checkbox])").count(), 1, "sign-up asks for the email only");
  const boxes = pg.locator(".legal-casillas input[type=checkbox]");
  assert.ok(
    (await boxes.count()) === 2 &&
      (await boxes.nth(0).isChecked()) === false &&
      (await boxes.nth(1).isChecked()) === false
  );
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await pg.click("#lg-crear-ok");
  await expect(pg.locator(".legal-borrador")).toContainText("preparaci");
  await expect(pg.locator(".legal-error")).toContainText("preparaci");
  assert.ok(!fake.llamadas.some((c) => c[1] === "/auth/v1/signup"));
  assert.ok(await pg.locator("#lg-crear-ok").isVisible());
  assert.ok(!errors.length, JSON.stringify(errors));
  await ctx.close();
}

async function testSignupAndEvidenceRecord(nav: Browser, url: string): Promise<void> {
  const { fake, ctx, pg, errors } = await fakeAndPage(nav, undefined, undefined, true);
  await pg.goto(url);
  await pg.waitForSelector("#lg-crear");
  await activate(pg);
  await createForm(pg);
  const boxes = pg.locator(".legal-casillas input[type=checkbox]");
  assert.ok((await boxes.count()) === 2 && !(await boxes.nth(0).isChecked()) && !(await boxes.nth(1).isChecked()));
  // The links show the document keeping the data entered.
  for (const [type, title] of [
    ["terminos", "Términos de prueba"],
    ["privacidad", "Privacidad de prueba"],
  ]) {
    await pg.locator(`#login .legal-casillas [data-legal-doc="${type}"]`).click();
    await expect(pg.locator(".legal-documento")).toContainText(title);
    // Bold and bullets are elements; text that looks like markup stays text and no literal "**" is shown.
    await expect(pg.locator(".legal-documento strong")).toHaveText("ficticio");
    await expect(pg.locator(".legal-documento em")).toHaveText("Segunda");
    await expect(pg.locator(".legal-documento ul > li")).toHaveCount(2);
    await expect(pg.locator(".legal-documento p")).toContainText("<b>no es marcado</b>");
    assert.equal(await pg.locator(".legal-documento b").count(), 0);
    assert.ok(!(await pg.locator(".legal-documento").innerText()).includes("**"));
    await expect(pg.locator("[data-descargar-documento]")).toBeVisible();
    assert.equal(await pg.locator("#lg-correo").inputValue(), "alta@x.com");
    await pg.click("[data-cerrar-documento]");
    assert.equal(await pg.locator("#lg-correo").inputValue(), "alta@x.com");
  }
  await boxes.nth(0).check();
  await pg.click("#lg-crear-ok");
  await expect(pg.locator(".legal-error")).toContainText("por separado");
  assert.ok(!fake.llamadas.some((c) => c[1] === "/auth/v1/signup"));
  await boxes.nth(1).check();
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("#lg-k1");
  assert.ok((await pg.locator("label[for=lg-nombre]").innerText()).toLowerCase().includes("opcional"));
  assert.equal(await pg.locator("#lg-nombre").inputValue(), "");
  await pg.fill("#lg-k1", "clave1234");
  await pg.fill("#lg-k2", "clave1234");
  await pg.click("#lg-guardar");
  await pg.fill("#lg-empresa", "Empresa Legal");
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("body.listo");
  assert.equal(await pg.locator("#lg-nombre").count(), 0);
  // "Download my acceptances" lives in Settings → About only: never on the sign-in / loading screen.
  assert.equal(await pg.locator("#login [data-legal-exportar]").count(), 0);
  await pg.goto(url + "#/config/acerca");
  await pg.waitForSelector("[data-legal-exportar]");
  const signup = fake.llamadas
    .filter((c) => c[1] === "/auth/v1/signup")
    .map((c) => c[2])
    .at(-1);
  assert.equal(get(get(signup, "data", {}), "nombre", ""), "");
  const meta = get(get(signup, "data", {}), "routero_legal", {});
  assert.ok(
    get(meta, "contexto", null) === "registro" &&
      get(meta, "terminos", null) === true &&
      get(meta, "privacidad", null) === true
  );
  assert.deepEqual(Object.keys(get(meta, "documentos", {})).sort(), [
    "cookies",
    "privacidad",
    "reembolsos",
    "terminos",
  ]);
  assert.ok(
    !JSON.stringify(meta).toLowerCase().includes("marketing") &&
      !JSON.stringify(meta).toLowerCase().includes("cookies_consent")
  );
  assert.equal(fake.eventos_legales.length, 1);
  const stateI = fake.llamadas.flatMap((c, i) => (c[1].endsWith("routero_legal_estado") ? [i] : []));
  const legalI = fake.llamadas.flatMap((c, i) => (c[1].endsWith("routero_legal_aceptar") ? [i] : []));
  assert.ok(stateI.length && legalI.length === 1 && stateI[0] < legalI[0]);
  const ev = fake.eventos_legales[0];
  assert.ok(ev.correo_auth === "alta@x.com" && ev.p_contexto === "registro");
  assert.ok(ev.p_empresa === null && /^[0-9a-f-]{36}$/.test(ev.p_evento));
  assert.equal(ev.p_usuario_esperado, L.uid("alta@x.com"));
  assert.ok(ev.p_terminos === true && ev.p_privacidad === true);
  const keys = Object.keys(DOCS);
  assert.deepEqual(
    Object.fromEntries(keys.map((k) => [k, ev.p_documentos[k].id])),
    Object.fromEntries(keys.map((k) => [k, DOCS[k].id]))
  );
  assert.ok(ev.p_ocurrida_cliente && keys.every((k) => ev.p_documentos[k].sha256 === DOCS[k].sha256));
  assert.ok(!errors.length, JSON.stringify(errors));
  await ctx.close();
}

async function testInvitationByManager(nav: Browser, url: string): Promise<void> {
  const { fake, ctx, pg, errors } = await fakeAndPage(nav, undefined, undefined, true);
  fake.vigentes.add("dueno@x.com");
  await pg.goto(url);
  await pg.waitForSelector("#lg-correo");
  await activate(pg);
  await enter(pg);
  await pg.waitForSelector("body.listo");
  assert.ok(
    (await pg.locator(".legal-capa").count()) === 0 && !fake.eventos_legales.length,
    "with a current acceptance it is not asked again"
  );
  await pg.evaluate(() => {
    location.hash = "#/config/equipo";
  });
  await pg.waitForSelector("#eq-invitar");
  assert.ok((await pg.locator("#eq-personas .legal-casillas").count()) === 0, "invitar no pide casillas");
  await pg.fill("#eq-correo", "invitado@x.com");
  await pg.click("#eq-invitar");
  await pg.waitForSelector("#eq-pendientes .fila-lista");
  assert.ok(fake.llamadas.some((c) => c[1].endsWith("routero_invitar_perfil")));
  assert.ok(!fake.eventos_legales.length);
  assert.ok(!errors.length, JSON.stringify(errors));
  await ctx.close();
}

/** Without a current acceptance (never accepted, or a new version) it is asked once on sign-in; afterwards no more. */
async function testSessionAsksOnce(nav: Browser, url: string): Promise<void> {
  const { fake, ctx, pg, errors } = await fakeAndPage(nav, undefined, undefined, true);
  await pg.goto(url);
  await pg.waitForSelector("#lg-correo");
  await activate(pg);
  await enter(pg);
  await pg.waitForSelector(".legal-capa");
  const boxes = pg.locator(".legal-capa .legal-casillas input[type=checkbox]");
  assert.ok((await boxes.count()) === 2 && !(await boxes.nth(0).isChecked()) && !(await boxes.nth(1).isChecked()));
  await pg.click("[data-legal-continuar]");
  await expect(pg.locator(".legal-capa .legal-error")).toContainText("por separado");
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await pg.click("[data-legal-continuar]");
  await pg.waitForSelector("body.listo");
  const ev = fake.eventos_legales.filter((e) => e.p_contexto === "sesion");
  assert.ok(
    ev.length === 1 && ev[0].correo_auth === "dueno@x.com" && ev[0].p_terminos === true && ev[0].p_privacidad === true
  );
  assert.ok(!errors.length, JSON.stringify(errors));
  await ctx.close();
  // again from another device (new session): the server already has the current acceptance, it is not asked
  const { ctx: ctx2, pg: pg2 } = await L.newSession(nav, fake, "window.LP_SIN_LEGAL=false;");
  await pg2.goto(url);
  await pg2.waitForSelector("#lg-correo");
  await activate(pg2);
  await enter(pg2);
  await pg2.waitForSelector("body.listo");
  assert.ok((await pg2.locator(".legal-capa").count()) === 0 && fake.eventos_legales.length === 1);
  await ctx2.close();
}

async function testUnconditionalRecovery(nav: Browser, url: string): Promise<void> {
  const { fake, ctx, pg, errors } = await fakeAndPage(nav);
  await pg.goto(url);
  await pg.waitForSelector("#lg-olvide");
  await pg.click("#lg-olvide");
  await pg.waitForSelector("#lg-enviar");
  assert.ok((await pg.locator(".legal-casillas").count()) === 0, "recovering the password asks for no checkboxes");
  await pg.fill("#lg-correo", "dueno@x.com");
  await pg.click("#lg-enviar");
  await pg.waitForSelector("text=Revise su correo");
  assert.ok(fake.llamadas.some((c) => c[1] === "/auth/v1/recover"));
  assert.ok(!fake.llamadas.some((c) => c[1].endsWith("routero_legal_aceptar")));
  assert.ok(!errors.length, JSON.stringify(errors));
  await ctx.close();
}

async function testCustomerCardIsNotThirdPartyConsent(nav: Browser, url: string): Promise<void> {
  const { fake, ctx, pg, errors } = await fakeAndPage(nav, undefined, undefined, true);
  fake.vigentes.add("dueno@x.com");
  await pg.goto(url);
  await pg.waitForSelector("#lg-correo");
  await activate(pg);
  await enter(pg);
  await pg.waitForSelector("body.listo");
  await pg.evaluate(() => {
    location.hash = "#/clientes/nuevo";
  });
  await pg.waitForSelector("#cf-guardar");
  assert.ok((await pg.locator("#contenido .legal-casillas").count()) === 0, "guardar un cliente no pide casillas");
  await pg.fill("#cf-nombre", "Cliente Tercero");
  await pg.fill("#cf-direccion", "Calle 8");
  await pg.click("#cf-guardar");
  await pg.waitForFunction(() => location.hash.startsWith("#/clientes/") && location.hash !== "#/clientes/nuevo");
  assert.ok(!fake.eventos_legales.length, "a customer's record generates no legal evidence");
  assert.ok(!errors.length, JSON.stringify(errors));
  await ctx.close();
}

async function run(_name: string, url: string, nav: Browser): Promise<number> {
  const tests: [string, (nav: Browser, url: string) => Promise<void>][] = [
    ["test_borrador_bloquea", testDraftBlocks],
    ["test_registro_y_registro_de_evidencia", testSignupAndEvidenceRecord],
    ["test_invitacion_por_gestor", testInvitationByManager],
    ["test_sesion_pide_una_vez", testSessionAsksOnce],
    ["test_recuperacion_no_condicionada", testUnconditionalRecovery],
    ["test_ficha_cliente_no_es_consentimiento_tercero", testCustomerCardIsNotThirdPartyConsent],
  ];
  let failures = 0;
  for (const [name, test] of tests) {
    console.log("  - " + name);
    try {
      await test(nav, url);
    } catch (e) {
      failures += 1;
      console.error(e);
    }
  }
  return failures;
}

async function main(): Promise<void> {
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  const args = process.argv.slice(2);
  const which = args.length ? args : ["index", "dist"];
  let total = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  for (const name of which) {
    console.log(`\n== legales: ${routes[name]} ==`);
    total += await run(name, "file://" + routes[name], nav);
  }
  await nav.close();
  console.log("\n" + (!total ? "ALL GREEN" : `${total} walkthroughs with failures`));
  process.exit(total ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
