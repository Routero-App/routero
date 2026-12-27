/*
  tests/e2e_login.mts — Part C: sign-in, companies and roles (Playwright + Chrome).
  ALL calls to Supabase are intercepted (route/fulfill) with an in-memory fake server: the real Supabase is never touched.
  Any other http(s) request is blocked and counts as a failure.
  Usage: node tests/e2e_login.mts [index|dist]
  Cases: sign in ok · wrong password · no company · two companies · each role sees its menu ·
  sign out · forbidden route redirects · forgot my password · invitation · company brand ·
  no costs for dispatch · salesperson only sees their sales · off without ROUTERO.
*/
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page, type Request, type Route } from "playwright";
import { expect } from "@playwright/test";
import { indexPath } from "./helper_page.mts";
import { LANGUAGE_ES } from "./language_es.mts";
import { INIT as SEMILLA_REAL, photoPaths } from "./seed_la_popular.mts"; // the invented catalog as fixture (tests/test-data/)

declare const LP: any; // page global of the app

export const APP_ROOT = path.resolve(import.meta.dirname, "..");
export const CAP = path.join(APP_ROOT, "tests", "screenshots");
fs.mkdirSync(CAP, { recursive: true });
// Fake Supabase project: the app's source carries no URL/key any more (they come from the environment at build time), so the tests
// configure window.ROUTERO themselves (see ROUTERO_INIT) and every request to this host is answered by the fake server below.
export const HOST = "pruebas-routero-falso.supabase.co";
export const KEY = "sb_publishable_pruebas_falsa_0000";
export const ROUTERO_INIT = `if (window.ROUTERO === undefined) window.ROUTERO = { url: 'https://${HOST}', publishableKey: '${KEY}' };`;
export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers":
    "authorization, apikey, content-type, x-client-info, x-supabase-api-version, prefer, accept-profile, content-profile, range, accept",
  "access-control-expose-headers": "content-range",
};

/** Escapes a literal for use inside a JavaScript RegExp. */
export function escapeText(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\\-/]/g, "\\$&");
}

/** JSON of loose shape (request bodies, memberships, plans...). */
export type Json = any;
export type User = { clave: string; nombre?: string };
export type Membership = Record<string, Json>;
/** A recorded call: [method, path, body, full url]. */
export type Call = [string, string, Json, string];

/** json.dumps of Python for plain data (", " and ": " separators, ASCII only), so the fake JWT is byte-identical to the Python one. */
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

export function b64(d: unknown): string {
  return Buffer.from(pyDumps(d)).toString("base64url");
}

export function uid(email: string): string {
  const h = crypto.createHash("md5").update(email).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** Fake Supabase. usuarios = {correo: {clave, nombre}}; membresias = {correo: [ {empresa_id, empresa, rol, marca} ]} */
export class FakeServer {
  usuarios: Record<string, User>;
  membresias: Record<string, Membership[]>;
  confirmar: boolean;
  llamadas: Call[] = [];
  externas: string[] = [];
  sin_confirmar: Set<string> = new Set(); // accounts that signed up but did not open the email
  reenvio_modo = "ok"; // "ok" | "limite"
  /** answer of routero_prueba_disponible: null = a free trial is available, "cuenta" / "ip" = none (the dialog before creating a company) */
  sinPrueba: "cuenta" | "ip" | null = null;
  /** per-person preferences (routero_mis_preferencias / routero_guardar_preferencia), keyed by email */
  preferencias: Record<string, Record<string, Json>> = {};
  /** the one entity this fake really stores: customers per company (routero_aplicar → routero_cambios_desde), so a device that
   *  signs in again sees what was saved (the app keeps nothing on the device). Other entities are only acknowledged. */
  clientes: Record<string, { id: string; version: number; datos: Json; revision: number }[]> = {};
  /** every company has its config row from creation (migration 20261203000900): the client takes its version as the base of
   *  every settings change, so the fake serves one per company and merges routero_aplicar('config') into it */
  config: Record<string, { version: number; datos: Record<string, Json>; revision: number }> = {};
  revision = 0;
  /** CAPTCHA protection on (Supabase Auth → Attack Protection): sign-in, sign-up, resend and recover need an unused captcha token. */
  captcha = false;
  captchasUsados: string[] = [];
  configDe(company: string) {
    return (this.config[company] ??= { version: 1, datos: {}, revision: ++this.revision });
  }
  /** open invitations by id (migration 20261205000800): routero_invitaciones_pendientes lists the ones addressed to the signed-in email,
   *  routero_aceptar_invitacion / routero_rechazar_invitacion work by id, routero_equipo lists the company's own. No codes anywhere. */
  invitaciones: Record<string, Json> = {};
  /** adds an open invitation for `correo` to company `empresa_id` and returns its id */
  invitar(
    email: string,
    company_id: string,
    company: string,
    profile_id = "p-vendedor",
    profile = "Vendedor",
    by = "Dora Dueña"
  ): string {
    const id = "inv-" + (Object.keys(this.invitaciones).length + 1);
    this.invitaciones[id] = {
      id,
      correo: email,
      empresa_id: company_id,
      empresa: { id: company_id, nombre: company },
      perfil: { id: profile_id, nombre: profile },
      vence: "2026-12-20T12:00:00Z",
      invitado_por_nombre: by,
    };
    return id;
  }

  constructor(users: Record<string, User>, memberships: Record<string, Membership[]>, confirm = false) {
    this.usuarios = users;
    this.membresias = memberships;
    this.confirmar = confirm;
  }

  sesion(email: string): Json {
    const u = this.usuarios[email];
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const jwt = [
      b64({ alg: "HS256", typ: "JWT" }),
      b64({ sub: uid(email), email: email, aud: "authenticated", role: "authenticated", exp }),
      "firma",
    ].join(".");
    const user = {
      id: uid(email),
      aud: "authenticated",
      role: "authenticated",
      email: email,
      app_metadata: {},
      user_metadata: { nombre: u.nombre ?? "" },
      identities: [{ id: uid(email) }],
      created_at: "2026-11-16T00:00:00Z",
    };
    return {
      access_token: jwt,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: exp,
      refresh_token: "r-" + uid(email),
      user,
    };
  }

  correo_de(headers: Record<string, string>): string | null {
    const m = /^Bearer (.+)/.exec(headers["authorization"] ?? "");
    if (!m) return null;
    try {
      const p = m[1].split(".")[1];
      return JSON.parse(Buffer.from(p, "base64url").toString("utf8")).email ?? null;
    } catch {
      return null;
    }
  }

  membresiasDe(c: string): Membership[] {
    return (this.membresias[c] ??= []);
  }

  /** The rows of this fake's stored entities (customers, config) with a revision above `desde`, oldest first. */
  cambiosDesde(company: string, since: number): Json[] {
    const cfg = this.configDe(company);
    const changes: Json[] = (this.clientes[company] ?? [])
      .filter((c) => c.revision > since)
      .map((c) => ({
        entidad: "clientes",
        id: c.id,
        revision: c.revision,
        baja: false,
        fila: { id: c.id, version: c.version, datos: c.datos },
      }));
    if (cfg.revision > since)
      changes.push({
        entidad: "config",
        id: company,
        revision: cfg.revision,
        baja: false,
        fila: { id: company, version: cfg.version, datos: cfg.datos },
      });
    changes.sort((a, b) => a.revision - b.revision);
    return changes;
  }

  async manejar(route: Route, req: Request): Promise<void> {
    const url = req.url();
    const method = req.method();
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers())) h[k.toLowerCase()] = v;
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const routePath = url.replace(/^https:\/\/[^/]+/, "").split("?")[0];
    let body: Json = {};
    try {
      body = JSON.parse(req.postData() || "{}");
    } catch {
      /* body is not JSON: treated as empty */
    }
    this.llamadas.push([method, routePath, body, url]);
    const ok = (data: Json, st = 200) =>
      route.fulfill({
        status: st,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify(data),
      });
    const bad = (st: number, code: string, msg: string) =>
      ok({ code: st, error_code: code, msg: msg, message: msg }, st);
    const withCaptcha =
      ["/auth/v1/signup", "/auth/v1/resend", "/auth/v1/recover"].includes(routePath) ||
      (routePath === "/auth/v1/token" && url.includes("grant_type=password"));
    if (this.captcha && withCaptcha) {
      // what GoTrue checks: a token is present, the provider accepts it, and it was never used before
      const t = (body.gotrue_meta_security || {}).captcha_token;
      if (!t || !String(t).startsWith("tok-") || this.captchasUsados.includes(t))
        return bad(400, "captcha_failed", "captcha protection: request disallowed (timeout-or-duplicate)");
      this.captchasUsados.push(t);
    }
    if (routePath === "/auth/v1/token") {
      const c = (body.email || "").toLowerCase();
      if (!Object.hasOwn(this.usuarios, c) || this.usuarios[c].clave !== body.password)
        return bad(400, "invalid_credentials", "Invalid login credentials");
      if (this.sin_confirmar.has(c)) return bad(400, "email_not_confirmed", "Email not confirmed");
      return ok(this.sesion(c));
    }
    if (routePath === "/auth/v1/signup") {
      const c = body.email.toLowerCase();
      if (Object.hasOwn(this.usuarios, c)) {
        const s = this.sesion(c).user;
        s.identities = [];
        return ok(s);
      }
      this.usuarios[c] = { clave: body.password, nombre: (body.data || {}).nombre ?? "" };
      this.membresiasDe(c);
      if (this.confirmar) this.sin_confirmar.add(c);
      return ok(this.confirmar ? this.sesion(c).user : this.sesion(c));
    }
    if (routePath === "/auth/v1/resend") {
      if (this.reenvio_modo === "limite")
        return bad(
          429,
          "over_email_send_rate_limit",
          "For security purposes, you can only request this once every 60 seconds"
        );
      return ok({});
    }
    if (routePath === "/auth/v1/recover") return ok({});
    if (routePath === "/auth/v1/logout") return route.fulfill({ status: 204, headers: CORS });
    if (routePath === "/auth/v1/user") {
      const c = this.correo_de(h);
      if (method === "PUT" && c)
        this.usuarios[c].clave = Object.hasOwn(body, "password") ? body.password : this.usuarios[c].clave;
      return c ? ok(this.sesion(c).user) : bad(401, "no_authorization", "missing");
    }
    if (routePath.startsWith("/rest/v1/rpc/")) {
      const c = this.correo_de(h);
      const fn = routePath.split("/").at(-1);
      if (!c) return ok({ code: "42501", message: "permission denied for function " + fn }, 401);
      if (fn === "routero_mis_membresias") return ok(this.membresias[c] ?? []);
      if (fn === "routero_mis_preferencias") return ok(this.preferencias[c] ?? {});
      if (fn === "routero_guardar_preferencia") {
        const d = { ...(this.preferencias[c] ?? {}) };
        if (body.p_valor === null || body.p_valor === undefined) delete d[body.p_clave];
        else d[body.p_clave] = body.p_valor;
        this.preferencias[c] = d;
        return ok(d);
      }
      if (fn === "routero_prueba_disponible") return ok(this.sinPrueba);
      if (fn === "routero_crear_empresa") {
        if (!(body.p_nombre || "").trim()) return ok({ code: "22023", message: "nombre invalido" }, 400);
        const eid = "e-" + uid(body.p_nombre).slice(0, 6);
        this.membresiasDe(c).push({
          empresa_id: eid,
          empresa: body.p_nombre.trim(),
          rol: "dueno",
          marca: { nombre: body.p_nombre.trim() },
        });
        return ok({ empresa_id: eid, rol: "dueno" });
      }
      if (fn === "routero_invitaciones_pendientes")
        return ok(
          Object.values(this.invitaciones)
            .filter((i) => i.correo === c)
            .map(({ id, empresa: company, perfil: profile, vence: expires, invitado_por_nombre: invited_by_name }) => ({
              id,
              empresa: company,
              perfil: profile,
              vence: expires,
              invitado_por_nombre: invited_by_name,
            }))
        );
      if (fn === "routero_aceptar_invitacion") {
        const inv = this.invitaciones[body.p_id];
        if (!inv || inv.correo !== c) return ok({ code: "22023", message: "invitacion invalida" }, 400);
        delete this.invitaciones[inv.id];
        this.membresiasDe(c).push({
          empresa_id: inv.empresa_id,
          empresa: inv.empresa.nombre,
          rol: inv.perfil.id.replace(/^p-/, ""),
          marca: {},
        });
        return ok({ empresa_id: inv.empresa_id, rol: inv.perfil.id.replace(/^p-/, ""), perfil_id: inv.perfil.id });
      }
      if (fn === "routero_rechazar_invitacion") {
        const inv = this.invitaciones[body.p_id];
        if (!inv || inv.correo !== c) return ok({ code: "22023", message: "invitacion invalida" }, 400);
        delete this.invitaciones[inv.id];
        return ok({ estado: "rechazada" });
      }
      if (fn === "routero_cancelar_invitacion") {
        const inv = this.invitaciones[body.p_id];
        if (!inv || inv.empresa_id !== body.p_empresa)
          return ok({ code: "22023", message: "invitacion invalida" }, 400);
        delete this.invitaciones[inv.id];
        return ok({ estado: "cancelada" });
      }
      if (fn === "routero_equipo") {
        return ok({
          miembros: [
            {
              usuario_id: uid(c),
              correo: c,
              rol: "dueno",
              perfil_id: "p-dueno",
              perfil: "Dueño",
              activa: true,
            },
            {
              usuario_id: "u-2",
              correo: "vende@x.com",
              rol: "vendedor",
              perfil_id: "p-vendedor",
              perfil: "Vendedor",
              activa: true,
            },
          ],
          invitaciones: Object.values(this.invitaciones)
            .filter((i) => i.empresa_id === body.p_empresa)
            .map((i) => ({
              id: i.id,
              correo: i.correo,
              rol: null,
              perfil_id: i.perfil.id,
              perfil: i.perfil.nombre,
              vence: i.vence,
            })),
        });
      }
      if (fn === "routero_perfiles") {
        return ok(
          [
            ["dueno", "Dueño"],
            ["despacho", "Despacho"],
            ["vendedor", "Vendedor"],
            ["chofer", "Chofer"],
          ].map(([k, n]) => ({
            id: "p-" + k,
            version: 1,
            nombre: n,
            color: "#336699",
            permisos: [],
            alcance_ventas: "todas",
            pantalla_inicial: "inicio",
            plantilla: k,
            en_uso: 1,
          }))
        );
      }
      if (fn === "routero_invitar_perfil") {
        const profile = String(body.p_perfil).replace(/^p-/, "");
        const id = this.invitar(
          String(body.p_correo).toLowerCase(),
          body.p_empresa,
          this.membresiasDe(c).find((m) => m.empresa_id === body.p_empresa)?.empresa ?? "",
          body.p_perfil,
          profile.charAt(0).toUpperCase() + profile.slice(1)
        );
        return ok({ id, correo: this.invitaciones[id].correo, vence: this.invitaciones[id].vence });
      }
      if (fn === "routero_guardar_marca" || fn === "routero_cambiar_miembro") return ok({ estado: "aplicada" });
      if (
        [
          "routero_variante_guardar",
          "routero_inventario_registrar",
          "routero_camion_guardar",
          "routero_venta_confirmar",
          "routero_abono_registrar",
          "routero_ruta_guardar",
        ].includes(fn as string)
      )
        return ok({ estado: "aplicada", version: 1, revision: 1 });
      if (fn === "routero_guardar_personalizacion") {
        // like the server: the version goes up and every membership of that company sees it
        let ver = 0;
        for (const list of Object.values(this.membresias)) {
          for (const m of list) {
            if (m.empresa_id === body.p_empresa) {
              ver = (m.personalizacion_version ?? 0) + 1;
              m.personalizacion = body.p_personalizacion;
              m.personalizacion_version = ver;
            }
          }
        }
        return ok({ estado: "aplicada", version: ver });
      }
      if (fn === "routero_personalizacion") {
        for (const list of Object.values(this.membresias)) {
          for (const m of list) {
            if (m.empresa_id === body.p_empresa) {
              return ok({ version: m.personalizacion_version ?? 0, datos: m.personalizacion ?? {} });
            }
          }
        }
        return ok(null);
      }
      if (fn === "routero_legal_estado")
        // a build with sign-in on and published legal documents asks this at every sign-in (dist after the csp test)
        return ok({ usuario_id: uid(String(this.correo_de(h))), habilitado: false, vigente: true });
      if (fn === "routero_legal_aceptar")
        return ok({ id: body.p_evento, fecha_servidor: "2026-11-25T20:00:00Z", registrado: true });
      if (fn === "routero_cambios_desde") {
        const r = this.cambiosDesde(body.p_empresa, Number(body.p_revision ?? 0));
        // a read of given ids (routero_filas through the same function) carries no plan; this fake keeps no plan state
        return ok({ estado: "ok", revision: this.revision, hay_mas: false, cambios: r });
      }
      if (fn === "routero_filas") {
        const ids = (body.p_ids ?? []) as string[];
        const r = this.cambiosDesde(body.p_empresa, Number(body.p_revision ?? 0)).filter(
          (c) => c.entidad === body.p_entidad && ids.includes(c.id)
        );
        return ok({ estado: "ok", revision: this.revision, hay_mas: false, cambios: r });
      }
      if (fn === "routero_sync_compacto") {
        // first sync in one page: every row this fake stores (customers and config), the snapshot revision, no next page
        const sales = body.p_modo === "ventas" || body.p_modo === "historial";
        return ok({
          estado: "ok",
          tope: this.revision,
          corte: new Date().toISOString(),
          cambios: sales ? [] : this.cambiosDesde(body.p_empresa, 0),
          siguiente: null,
        });
      }
      if (fn === "routero_aplicar") {
        if (body.p_entidad === "clientes") {
          const list = (this.clientes[body.p_empresa] ??= []);
          const ex = list.find((c) => c.id === body.p_id);
          const row = {
            id: body.p_id,
            version: (ex?.version ?? 0) + 1,
            datos: {
              ...(ex?.datos as Record<string, Json> | undefined),
              ...(body.p_cambios as Record<string, Json>),
            },
            revision: ++this.revision,
          };
          if (ex) Object.assign(ex, row);
          else list.push(row);
          return ok({ estado: "aplicada", version: row.version, revision: row.revision });
        }
        if (body.p_entidad === "config") {
          const cfg = this.configDe(body.p_empresa);
          if (body.p_version !== cfg.version) return ok({ estado: "conflicto_o_inaccesible" });
          cfg.datos = { ...cfg.datos, ...(body.p_cambios as Record<string, Json>) };
          cfg.version += 1;
          cfg.revision = ++this.revision;
          return ok({ estado: "aplicada", version: cfg.version, revision: cfg.revision });
        }
        return ok({ estado: "aplicada", version: 1, revision: ++this.revision });
      }
      return ok({ code: "42883", message: "function does not exist" }, 404);
    }
    return bad(404, "no_encontrado", "ruta no simulada: " + routePath);
  }
}

export interface NewContext {
  ctx: BrowserContext;
  pg: Page;
  /** console errors/warnings and page errors collected from the page (Python hung this on `pg.errores`). */
  errores: string[];
}

export async function newSession(
  nav: Browser,
  fake: FakeServer,
  extraInit = "",
  _noLogin = false
): Promise<NewContext> {
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      LANGUAGE_ES +
      "window.LP_SIN_LEGAL = true; window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;" +
      extraInit +
      ROUTERO_INIT
  );
  await photoPaths(ctx);
  // anything that is not the fake server is blocked and counted
  await ctx.route(new RegExp("^https?://(?!" + escapeText(HOST) + ")"), async (route, req) => {
    fake.externas.push(req.url());
    await route.abort();
  });
  await ctx.route(new RegExp("^https://" + escapeText(HOST) + "/"), (route, req) => fake.manejar(route, req));
  await ctx.routeWebSocket(new RegExp("^wss://" + escapeText(HOST) + "/"), () => {}); // simulated Realtime: never reaches the internet
  const pg = await ctx.newPage();
  const errors: string[] = [];
  pg.on("console", (m) => {
    if ((m.type() === "error" || m.type() === "warning") && !m.text().includes("Failed to load resource")) {
      errors.push(m.text());
    }
  });
  pg.on("pageerror", (e) => errors.push(e.message));
  return { ctx, pg, errores: errors };
}

export async function menu(pg: Page): Promise<(string | null)[]> {
  return pg.evaluate(() => [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent));
}

/** From the open "Create account" form to the company form, on a project that doesn't ask to confirm the email: email and legal boxes,
 *  then the password. With a company name it also creates the company. */
export async function createAccount(pg: Page, email: string, password: string, company?: string): Promise<void> {
  await pg.waitForSelector("#lg-crear-ok");
  await pg.fill("#lg-correo", email);
  const boxes = pg.locator("#login .legal-casillas input[type=checkbox]");
  for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("#lg-k1");
  await pg.fill("#lg-k1", password);
  await pg.fill("#lg-k2", password);
  await pg.click("#lg-guardar");
  await pg.waitForSelector("#lg-empresa");
  if (company === undefined) return;
  await pg.fill("#lg-empresa", company);
  await pg.click("#lg-crear-ok");
}
export async function signIn(pg: Page, url: string, email: string, key: string): Promise<void> {
  await pg.goto(url);
  await pg.waitForSelector("#lg-correo");
  await pg.fill("#lg-correo", email);
  await pg.fill("#lg-clave", key);
  await pg.click("#lg-entrar");
}

/** A new company is born empty: the test creates its own product (with a UUID, as the person would in Catálogo). */
export async function realProduct(pg: Page, name = "Producto de la empresa"): Promise<string> {
  return pg.evaluate(
    (n) =>
      LP.datos.guardarProducto({
        nombre: n,
        categoria: "General",
        aplicaSodaTax: false,
        activo: true,
        variantes: [
          {
            tamano: "Unidad",
            sabor: "",
            unidades: 1,
            precio: 1500,
            existencias: 0,
            minimo: 0,
            activo: true,
            sinPrecio: false,
          },
        ],
      }).id,
    name
  );
}

export const RESEND_TEXTS: Record<string, Record<string, string>> = {
  es: {
    boton: "Reenviar el correo",
    ok: "Si esta dirección tiene un registro pendiente de confirmar",
    limite: "Se envió un mensaje hace un momento",
    espera: "Reenviar en",
    no_conf: "Falta confirmar su correo",
    otro: "en",
  },
  en: {
    boton: "Send the email again",
    ok: "If this address has a sign-up waiting to be confirmed",
    limite: "A message was sent a moment ago",
    espera: "Send again in",
    no_conf: "You still need to confirm your email",
    otro: "es",
  },
};

/** The redirect_to query parameter of a recorded Auth call (url is the last element). */
export function redirectOf(call: Call): string | null {
  return new URL(call[3]).searchParams.get("redirect_to");
}

/** The 'check your inbox' screen offers 'Send the email again' (new company and invitation), the not-confirmed sign-in offers it too,
 * the 60 s cooldown survives a redraw (language change), a rate-limit answer shows its own message, and the email is never stored. */
/** Fake Cloudflare Turnstile (the real script is never fetched): each render/reset hands out the next token "tok-N" a moment later. */
const TURNSTILE_FALSO = `window.turnstile = (function () {
  var n = 0, ids = 0, w = {};
  function dar(id) {
    if (window.__turnstileManual) { window.__turnstileDar = function () { if (w[id]) w[id].callback("tok-manual-" + (++n)); }; return; }
    setTimeout(function () { if (w[id]) w[id].callback("tok-" + (++n)); }, 30);
  }
  return {
    render: function (el, op) {
      var id = "w" + ids++;
      var f = document.createElement("div"); f.className = "turnstile-falso"; f.textContent = op.sitekey + " " + op.language;
      el.appendChild(f); w[id] = op; window.__turnstileRender = (window.__turnstileRender || 0) + 1; dar(id); return id;
    },
    reset: function (id) { dar(id); },
    remove: function (id) { delete w[id]; window.__turnstileRemove = (window.__turnstileRemove || 0) + 1; },
  };
})();`;

/** Sign-in, "forgot password", sign-up and resend each send a fresh Turnstile token; a refused token shows our message, never the server's. */
export async function captcha(url: string, nav: Browser, step: (t: string) => void): Promise<string[]> {
  const fake = new FakeServer({ "dueno@x.com": { clave: "clave-dueno", nombre: "Dora" } }, {}, true);
  fake.captcha = true;
  const SITEKEY = "1x00000000000000000000AA";
  const {
    ctx,
    pg,
    errores: errors,
  } = await newSession(
    nav,
    fake,
    `window.ROUTERO = { url: 'https://${HOST}', publishableKey: '${KEY}', captchaSiteKey: '${SITEKEY}' };`
  );
  let loads = 0;
  await ctx.route("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", (route) => {
    loads++;
    return route.fulfill({ status: 200, contentType: "text/javascript", body: TURNSTILE_FALSO });
  });
  const tokenOf = (route: string) =>
    fake.llamadas.filter((c) => c[1] === route).map((c) => (c[2].gotrue_meta_security || {}).captcha_token as string);
  await pg.goto(url);
  await pg.waitForSelector("#lg-entrar");
  // the widget sits right before the button, in the person's language
  await pg.waitForSelector(".lg-captcha .turnstile-falso");
  assert.equal(
    await pg.evaluate(() => document.querySelector(".lg-captcha")!.nextElementSibling!.id),
    "lg-entrar",
    "the widget goes right before the Sign in button"
  );
  assert.equal(await pg.textContent(".turnstile-falso"), SITEKEY + " es");
  // wrong password with a valid token, then the right one: each attempt carries a new token
  await pg.fill("#lg-correo", "dueno@x.com");
  await pg.fill("#lg-clave", "mala");
  await pg.click("#lg-entrar");
  await expect(pg.locator("#lg-error")).toHaveText("Correo o contraseña incorrectos.");
  // forgot my password: own screen, own widget, a token never used before
  await pg.click("#lg-olvide");
  await pg.waitForSelector(".lg-captcha .turnstile-falso");
  assert.equal(await pg.locator(".lg-captcha").count(), 1, "a single widget per screen");
  await pg.click("#lg-enviar");
  await pg.waitForSelector("text=Revise su correo");
  assert.equal(await pg.locator(".lg-captcha").count(), 0, "the screen without a form carries no widget");
  const t1 = tokenOf("/auth/v1/token")[0],
    t2 = tokenOf("/auth/v1/recover")[0];
  assert.ok(t1 && t2 && t1 !== t2, JSON.stringify([t1, t2]));
  step(
    "CAPTCHA: Sign in and Forgot my password each send their Turnstile token (widget before the button, in the language)"
  );
  // a token the server refuses (here: reused) shows our message and the next attempt gets a new token
  await pg.click("#lg-volver");
  await pg.waitForSelector(".lg-captcha .turnstile-falso");
  await pg.evaluate((t) => {
    // the first token of the sign-up form's widget is one already used: the server refuses it
    const ts = (window as any).turnstile;
    const render = ts.render;
    let done = false;
    ts.render = function (el: Element, op: any) {
      if (!done && document.getElementById("lg-crear-ok")) {
        done = true;
        const cb = op.callback;
        let first = true;
        op.callback = (x: string) => cb(first ? ((first = false), t) : x);
      }
      return render(el, op);
    };
  }, t1);
  await pg.evaluate(() => (document.querySelector("#lg-crear") as HTMLElement).click());
  await pg.waitForSelector("#lg-crear-ok");
  await pg.waitForSelector(".lg-captcha .turnstile-falso");
  await pg.fill("#lg-correo", "nueva@x.com");
  await pg.click("#lg-crear-ok");
  await expect(pg.locator("#lg-error")).toHaveText(
    "No pudimos comprobar que la solicitud viene de una persona. Espere un momento e intente otra vez."
  );
  await pg.click("#lg-crear-ok");
  await pg.waitForSelector("#lg-reenviar");
  const highs = tokenOf("/auth/v1/signup");
  assert.ok(highs.length === 2 && highs[0] === t1 && highs[1] && highs[1] !== t1, JSON.stringify(highs));
  step("CAPTCHA: a refused token shows our message (not the server's) and the next attempt carries a new one");
  // "check your inbox": the resend link has its widget too
  await pg.waitForSelector(".lg-captcha .turnstile-falso");
  assert.equal(await pg.evaluate(() => document.querySelector(".lg-captcha")!.nextElementSibling!.id), "lg-reenviar");
  await pg.click("#lg-reenviar");
  await pg.waitForSelector("#lg-reenvio-msg:not(:empty)");
  const re = tokenOf("/auth/v1/resend");
  assert.ok(re.length === 1 && !highs.includes(re[0]), JSON.stringify(re));
  assert.equal(loads, 1, "the Turnstile script is requested only once");
  assert.ok(
    (await pg.evaluate(() => (window as any).__turnstileRemove)) >= 3,
    "each screen change removes the previous widget"
  );
  step("CAPTCHA: Resend the email sends its token; the script loads once and each screen removes the previous widget");
  // a widget that waits for the person (the "Verify you are human" box): pressing Entrar says to tick it instead of looking stuck
  // on "Entrando…" with no hint (tester, Dec 20); ticking it lets the same sign-in go on
  await ctx.addInitScript(() => {
    (window as any).__turnstileManual = true;
  });
  await pg.reload();
  await pg.waitForSelector(".lg-captcha .turnstile-falso");
  await pg.fill("#lg-correo", "dueno@x.com");
  await pg.fill("#lg-clave", "mala");
  await pg.click("#lg-entrar");
  await expect(pg.locator(".lg-captcha-aviso")).toHaveText('Marca "Verifica que eres humano" arriba para continuar.');
  await pg.evaluate(() => (window as any).__turnstileDar());
  await expect(pg.locator("#lg-error")).toHaveText("Correo o contraseña incorrectos.");
  await expect(pg.locator(".lg-captcha-aviso")).toHaveCount(0);
  step("CAPTCHA: without ticking the box, Sign in asks to tick it; once ticked, the same attempt goes on");
  assert.ok(!fake.externas.length, JSON.stringify(fake.externas));
  await ctx.close();
  return errors;
}

export async function resendEmail(
  _name: string,
  url: string,
  nav: Browser,
  step: (t: string) => void
): Promise<string[]> {
  const errors: string[] = [];
  const resends = (fake: FakeServer) => fake.llamadas.filter((c) => c[1] === "/auth/v1/resend");
  const highs = (fake: FakeServer) => fake.llamadas.filter((c) => c[1] === "/auth/v1/signup");
  for (const language of ["es", "en"]) {
    const T = RESEND_TEXTS[language];
    const fake = new FakeServer({}, {}, true);
    const start = `window.LP_IDIOMA_INICIAL = '${language}';`;
    {
      // a) new company
      const { ctx, pg, errores: errs } = await newSession(nav, fake, start);
      await pg.goto(url);
      await pg.waitForSelector("#lg-crear");
      await pg.click("#lg-crear");
      await pg.waitForSelector("#lg-crear-ok");
      await pg.fill("#lg-correo", "Pendiente@X.com");
      await pg.click("#lg-crear-ok");
      await pg.waitForSelector("#lg-reenviar");
      assert.equal(await pg.evaluate(() => document.getElementById("lg-reenviar")!.tagName), "BUTTON");
      await expect(pg.locator("#lg-reenviar")).toHaveText(T["boton"]);
      assert.equal(await pg.getAttribute("#lg-reenvio-msg", "role"), "status");
      assert.ok(!resends(fake).length, "opening the screen sends nothing");
      await pg.click("#lg-reenviar");
      await expect(pg.locator("#lg-reenvio-msg")).toContainText(T["ok"]);
      let sends = resends(fake);
      const high = highs(fake).at(-1) as Call;
      assert.ok(
        sends.length === 1 && sends[0][2].email === "pendiente@x.com" && sends[0][2].type === "signup",
        JSON.stringify(sends)
      );
      assert.ok(
        redirectOf(sends[0]) && redirectOf(sends[0]) === redirectOf(high),
        JSON.stringify([redirectOf(sends[0]), redirectOf(high)])
      );
      await expect(pg.locator("#lg-reenviar")).toHaveAttribute("aria-disabled", "true");
      assert.ok((await pg.innerText("#lg-reenviar")).includes(T["espera"]));
      assert.equal(await pg.evaluate(() => document.activeElement!.id), "lg-reenviar", "focus stays on the button");
      await pg.click("#lg-reenviar", { force: true });
      await pg.waitForTimeout(200); // aria-disabled: Playwright would wait forever without force
      assert.equal(resends(fake).length, 1, "nothing is sent within the wait");
      // the cooldown and the answer survive a redraw (language change)
      const other = T["otro"];
      const T2 = RESEND_TEXTS[other];
      await pg.selectOption("#lg-idioma", other);
      await expect(pg.locator("#lg-reenviar")).toContainText(T2["espera"]);
      await expect(pg.locator("#lg-reenviar")).toHaveAttribute("aria-disabled", "true");
      await expect(pg.locator("#lg-reenvio-msg")).toContainText(T2["ok"]);
      await pg.click("#lg-reenviar", { force: true });
      await pg.waitForTimeout(200); // aria-disabled: Playwright would wait forever without force
      assert.equal(resends(fake).length, 1);
      const store = await pg.evaluate(() =>
        JSON.stringify(
          Object.keys(sessionStorage)
            .map((k) => [k, sessionStorage.getItem(k)])
            .concat(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))
        )
      );
      assert.ok(!store.toLowerCase().includes("pendiente@x.com"), store);
      assert.equal(await pg.evaluate(() => localStorage.length), 0, "nothing in localStorage, ever");
      const bases = await pg.evaluate(async () =>
        indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name as string) : []
      );
      assert.deepEqual(bases, [], "no IndexedDB databases: " + JSON.stringify(bases));
      errors.push(...errs);
      await ctx.close();
      step(
        `Reenviar el correo (${language}) — nueva empresa: botón real, un solo envío con el mismo redirect del alta, espera visible que sobrevive al cambio de idioma, nada guardado`
      );
    }
    {
      // b) sign-in before confirming: offers it for the typed address
      fake.usuarios["pendiente@x.com"].clave = "clave1234"; // an account from when the sign-up form still asked for the password
      const { ctx, pg, errores: errs } = await newSession(nav, fake, start);
      await pg.goto(url);
      await pg.waitForSelector("#lg-correo");
      assert.equal(await pg.locator("#lg-reenviar").count(), 0);
      await pg.fill("#lg-correo", "Pendiente@X.com");
      await pg.fill("#lg-clave", "clave1234");
      await pg.click("#lg-entrar");
      await expect(pg.locator("#lg-error")).toContainText(T["no_conf"]);
      await pg.waitForSelector("#lg-reenviar");
      await expect(pg.locator("#lg-reenviar")).toHaveText(T["boton"]);
      await pg.click("#lg-reenviar");
      await expect(pg.locator("#lg-reenvio-msg")).toContainText(T["ok"]);
      const sends = resends(fake);
      assert.ok(
        sends.length === 2 && sends[1][2].email === "pendiente@x.com" && sends[1][2].type === "signup",
        JSON.stringify(sends)
      );
      errors.push(...errs);
      await ctx.close();
      step(`Reenviar el correo (${language}) — entrar sin confirmar el correo lo ofrece para la dirección escrita`);
    }
    {
      // c) rate-limit answer on the resend of a sign-up (the redirect carries no invitation: invitations are matched by email)
      fake.reenvio_modo = "limite";
      const { ctx, pg, errores: errs } = await newSession(nav, fake, start);
      await pg.goto(url);
      await pg.waitForSelector("#lg-crear");
      await pg.click("#lg-crear");
      await pg.waitForSelector("#lg-crear-ok");
      await pg.fill("#lg-correo", "Invitado@X.com");
      await pg.click("#lg-crear-ok");
      await pg.waitForSelector("#lg-reenviar");
      await pg.click("#lg-reenviar");
      await expect(pg.locator("#lg-error")).toContainText(T["limite"]);
      assert.ok(!(await pg.innerText("#login")).toLowerCase().includes("security purposes"));
      const sends = resends(fake);
      const high = highs(fake).at(-1) as Call;
      assert.ok(sends.length === 3, String(sends.length));
      assert.equal(redirectOf(sends[2]), redirectOf(high));
      assert.ok(!(redirectOf(high) || "").includes("invitacion"), String(redirectOf(high)));
      errors.push(...errs);
      await ctx.close();
      step(
        `Reenviar el correo (${language}) — respuesta de límite de envíos: mensaje propio, sin texto del servidor; el redirect no lleva código de invitación`
      );
    }
  }
  return errors;
}

export async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const step = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const mem = (role: string, k: Record<string, Json> = {}): Membership => ({ ...M1, rol: role, ...k });
  const users: Record<string, User> = {};
  for (const [c, nm] of [
    ["dueno@x.com", "Dora Dueña"],
    ["desp@x.com", "Desi Despacho"],
    ["vende@x.com", "Vera Vendedora"],
    ["chofer@x.com", "Chano Chofer"],
    ["sin@x.com", "Sin Empresa"],
    ["dos@x.com", "Doble"],
  ])
    users[c] = { clave: "clave1234", nombre: nm };
  const memberships: Record<string, Membership[]> = {
    "dueno@x.com": [mem("dueno")],
    "desp@x.com": [mem("despacho")],
    "vende@x.com": [mem("vendedor")],
    "chofer@x.com": [mem("chofer")],
    "sin@x.com": [],
    "dos@x.com": [
      mem("vendedor"),
      {
        empresa_id: "e-2",
        empresa: "Empresa Dos",
        rol: "despacho",
        marca: { nombre: "Empresa Dos", colorPrincipal: "#0B3D2E", colorAcento: "#C2410C" },
      },
    ],
  };
  const fake = new FakeServer(users, memberships);
  const allErrors: string[] = [];

  // ---- 0) before signing in: neutral "Routero", even if this device remembers another company's brand ----
  {
    const { ctx, pg } = await newSession(nav, fake);
    await pg.goto(url);
    await pg.waitForSelector("#lg-correo");
    const title = await pg.title();
    assert.ok(title.startsWith("Routero") && !title.toLowerCase().includes("popular"), title);
    const body = await pg.evaluate(() => document.body.innerText.toLowerCase());
    assert.ok(!body.includes("popular"), "the sign-in screen shows the saved brand");
    assert.equal(await pg.evaluate(() => document.querySelector(".cargando-logo")!.textContent), "ROUTERO");
    assert.equal(await pg.evaluate(() => document.documentElement.style.getPropertyValue("--barra")), "");
    step("Before signing in (Routero mode) the screen and the title say Routero");
    await ctx.close();
  }

  // ---- 0b) while the company's first read runs, the loading screen shows the app skeleton (not a bare line of text) ----
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    let release: (() => void) | null = null;
    const retained = new Promise<void>((ok) => {
      release = ok;
    });
    // the first sync call is held until the test lets it go; the fake server answers it afterwards as usual
    await pg.route(
      new RegExp("^https://" + escapeText(HOST) + "/rest/v1/rpc/routero_sync_compacto"),
      async (route, req) => {
        await retained;
        await fake.manejar(route, req);
      }
    );
    await signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("#lg-esqueleto");
    assert.equal(await pg.locator("#lg-esqueleto").getAttribute("aria-hidden"), "true");
    assert.equal(
      await pg.locator("#lg-esqueleto .esqueleto").count(),
      13,
      "sidebar strip (4) + three cards (3 lines each)"
    );
    await expect(pg.locator("#login .sub")).toContainText("Routero");
    const animated = await pg.evaluate(
      () => getComputedStyle(document.querySelector("#lg-esqueleto .esqueleto")!).animationName
    );
    assert.equal(animated, "brillo", "the skeleton shimmers");
    await pg.screenshot({ path: path.join(CAP, `${name}-login-esqueleto.png`) });
    await pg.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await pg.evaluate(() => getComputedStyle(document.querySelector("#lg-esqueleto .esqueleto")!).animationName),
      "none",
      "no shimmer under reduced motion"
    );
    await pg.emulateMedia({ reducedMotion: "no-preference" });
    release!();
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    assert.equal(
      await pg.locator("#login, #lg-esqueleto").count(),
      0,
      "the loading screen is gone once the company is open"
    );
    step("While the company's first read arrives the app's skeleton shows (no animation with reduced motion)");
    await pg.unroute(new RegExp("^https://" + escapeText(HOST) + "/rest/v1/rpc/routero_sync_compacto"));
    allErrors.push(...errors);
    await ctx.close();
  }

  // ---- 1) sign in ok (owner) + remembered session + sign out ----
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    assert.equal(await pg.locator("#login").count(), 0);
    assert.deepEqual(await menu(pg), [
      "Inicio",
      "Punto de Venta",
      "Ventas",
      "Clientes",
      "Catálogo",
      "Inventario",
      "Entregas",
      "Pagos y Cobros",
      "Configuración",
    ]);
    await expect(pg.locator("#vendedor-actual")).toContainText("Dora Dueña");
    assert.ok((await pg.title()).includes("Empresa Uno"), await pg.title());
    assert.equal(await pg.evaluate(() => LP.datos.config().vendedorActual), "Dora Dueña");
    assert.equal(await pg.evaluate(() => LP.permisos.actual().rol), "dueno");
    step("Sign in with email and password: the owner sees the 9 screens, vendedorActual = their name");
    await pg.screenshot({ path: path.join(CAP, `${name}-login-dueno.png`) });
    await pg.waitForTimeout(500);
    await pg.reload();
    await pg.waitForSelector("body.listo");
    await pg.waitForTimeout(500);
    assert.ok((await pg.locator("#login").count()) === 0 && (await pg.locator("#nav-lateral .nav-item").count()) === 9);
    step("The session is remembered on the device (reloading doesn't ask for the password)");
    await pg.evaluate(() => {
      location.hash = "#/config/equipo";
    });
    await pg.waitForSelector("#eq-invitar");
    await pg.fill("#eq-correo", "alguien@x.com");
    await pg.selectOption("#eq-perfil", "p-chofer");
    await pg.click("#eq-invitar");
    await pg.waitForSelector("#eq-pendientes .fila-lista");
    await expect(pg.locator("#eq-pendientes")).toContainText("alguien@x.com");
    await expect(pg.locator("#eq-pendientes")).toContainText("Chofer");
    await expect(pg.locator("#eq-pendientes")).toContainText("Pídale que se registre o inicie sesión con este correo");
    assert.equal(
      await pg.locator("#eq-codigo, #eq-enlace, .codigo-invitacion").count(),
      0,
      "no code and no link are shown"
    );
    assert.equal(await pg.locator(".modal").count(), 0, "no dialog with a code to copy");
    const inv = fake.llamadas.filter((c) => c[1].endsWith("routero_invitar_perfil")).at(-1)![2];
    assert.deepEqual(inv, { p_empresa: "e-1", p_correo: "alguien@x.com", p_perfil: "p-chofer" });
    assert.deepEqual(await pg.evaluate(() => LP.login.sesion().empresaId), "e-1");
    // cancel: the row goes away through routero_cancelar_invitacion
    await pg.locator("#eq-pendientes .fila-lista button", { hasText: "Cancelar" }).click();
    await pg.waitForFunction(() => document.querySelectorAll("#eq-pendientes .fila-lista").length === 0);
    const cancel = fake.llamadas.filter((c) => c[1].endsWith("routero_cancelar_invitacion")).at(-1)![2];
    assert.equal(cancel.p_empresa, "e-1");
    assert.ok(typeof cancel.p_id === "string" && cancel.p_id.startsWith("inv-"));
    step(
      "Settings → Team (only whoever has equipo:gestionar): invites with a profile, shows the pending email with its expiry and 'Pídale que se registre o inicie sesión con este correo' (no code or link) and it can be cancelled"
    );
    // brand: the owner saves it and it is uploaded to the company
    await pg.evaluate(() => {
      location.hash = "#/config/empresa";
    });
    await pg.waitForSelector("#ce-c1");
    await pg.fill("#ce-c1", "#1D3557");
    await pg.locator("#sec-empresa [data-g]").click();
    await pg.waitForTimeout(500);
    const gm = fake.llamadas.filter((c) => c[1].endsWith("routero_guardar_marca"));
    assert.ok(
      gm.length && gm.at(-1)![2].p_marca.colorPrincipal === "#1D3557" && gm.at(-1)![2].p_empresa === "e-1",
      JSON.stringify(gm.slice(-1))
    );
    step("The brand the owner saves is uploaded to the company (routero_guardar_marca)");
    // per-entity sync: a new customer goes out as routero_aplicar (version 0, UUID) and the queue ends up empty
    const cid: string = await pg.evaluate(
      () =>
        LP.datos.guardarCliente({
          nombre: "Cliente Web",
          direccion: "Calle 9 #1",
          telefono: "215-555-0123",
          email: "web@example.com",
          tipo: "Restaurante",
          estadoCliente: "En Pausa",
          diasFijos: [1, 3],
        }).id
    );
    assert.match(cid, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    await pg.waitForFunction(
      () => LP.syncEntidad.cuentas().pendientes === 0 && LP.syncEntidad.texto() === "Al día",
      undefined,
      { timeout: 8000 }
    );
    const ap = fake.llamadas.filter((c) => c[1].endsWith("routero_aplicar")).at(-1)![2];
    assert.ok(
      ap.p_entidad === "clientes" &&
        ap.p_id === cid &&
        ap.p_version === 0 &&
        ap.p_cambios.nombre === "Cliente Web" &&
        ap.p_empresa === "e-1",
      JSON.stringify(ap)
    );
    assert.equal(await pg.evaluate((id) => LP.datos.cliente(id).version, cid), 1);
    assert.ok(fake.llamadas.some((c) => c[1].endsWith("routero_cambios_desde")));
    await expect(pg.locator("#sync-chip")).toHaveText("Al día");
    step(
      "Queue per entity: a new customer is sent with routero_aplicar (version 0, UUID), read with routero_cambios_desde and ends up 'Up to date'"
    );
    // online-only: the session lives in sessionStorage, the data only in memory, nothing in localStorage or IndexedDB
    const whereItLives = await pg.evaluate(async () => ({
      sesion: Object.keys(sessionStorage).filter((k) => /^routero-auth/.test(k)).length,
      local: localStorage.length,
      bases: indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [],
      empresa: Object.keys(sessionStorage).filter((k) => /^routero:[0-9a-f]{8}:empresa$/.test(k)).length,
    }));
    assert.deepEqual(whereItLives, { sesion: 1, local: 0, bases: [], empresa: 1 }, JSON.stringify(whereItLives));
    // reload: the company is read from the server again (memory starts empty) and the tab goes straight back in
    const readsBefore = fake.llamadas.filter((c) => c[1].endsWith("routero_cambios_desde")).length;
    await pg.reload();
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    assert.ok(
      fake.llamadas.filter((c) => c[1].endsWith("routero_cambios_desde")).length > readsBefore,
      "the reload read the company from the server"
    );
    // the customer is back because the (fake) server stored it and sent it in routero_cambios_desde, not from any local copy
    assert.equal(await pg.evaluate((id) => LP.datos.cliente(id) && LP.datos.cliente(id).version, cid), 1);
    // every customer attribute of the contract came back from the server (docs/SYNC_FIELDS_2026-12-03.md)
    assert.deepEqual(
      await pg.evaluate((id) => {
        const c = LP.datos.cliente(id);
        return { email: c.email, tipo: c.tipo, estadoCliente: c.estadoCliente, diasFijos: c.diasFijos };
      }, cid),
      { email: "web@example.com", tipo: "Restaurante", estadoCliente: "En Pausa", diasFijos: [1, 3] }
    );
    assert.ok(
      fake.llamadas.some((c) => c[1].endsWith("routero_cambios_desde")) &&
        (fake.clientes["e-1"] || []).some((c) => c.id === cid),
      "it came from the server"
    );
    step(
      "Reload: the tab's session and company (sessionStorage), data read again from the server; nothing in localStorage or IndexedDB"
    );
    await pg.click("#btn-salir");
    await pg.waitForSelector("#lg-correo");
    await pg.waitForTimeout(300);
    assert.equal(
      await pg.evaluate(() => sessionStorage.length + localStorage.length),
      0,
      "sign-out leaves the tab empty"
    );
    await pg.reload();
    await pg.waitForSelector("#lg-correo");
    assert.ok((await pg.locator("#nav-lateral .nav-item").count()) === 0 || (await pg.locator("#login").count()) !== 0);
    step("Sign out: back to the sign-in screen, the tab is left empty and on reload it still asks for the password");
    allErrors.push(...errors);
    await ctx.close();
  }

  // ---- 2) wrong password + forgot my password + show/hide ----
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "dueno@x.com", "mala");
    await expect(pg.locator("#lg-error")).toHaveText("Correo o contraseña incorrectos.");
    assert.ok(
      (await pg.locator("#login").count()) === 1 &&
        (await pg.evaluate(() => !document.body.classList.contains("listo")))
    );
    await pg.screenshot({ path: path.join(CAP, `${name}-login-error.png`) });
    assert.equal(await pg.getAttribute("#lg-clave", "type"), "password");
    await pg.click("[data-ver=lg-clave]");
    assert.equal(await pg.getAttribute("#lg-clave", "type"), "text");
    await pg.click("[data-ver=lg-clave]");
    assert.equal(await pg.getAttribute("#lg-clave", "type"), "password");
    await pg.fill("#lg-correo", "no-es-correo");
    await pg.click("#lg-entrar");
    await expect(pg.locator("#lg-correo-err")).toContainText("Escriba su correo");
    await expect(pg.locator("#lg-correo")).toBeFocused();
    step("Wrong password: error in Spanish, stays on the sign-in screen; show/hide and email validation");
    await pg.fill("#lg-correo", "dueno@x.com");
    await pg.click("#lg-olvide");
    await pg.fill("#lg-correo", "dueno@x.com");
    await pg.click("#lg-enviar");
    await pg.waitForSelector("text=Revise su correo");
    const rec = fake.llamadas.filter((c) => c[1] === "/auth/v1/recover").at(-1)!;
    assert.ok(rec[2].email === "dueno@x.com" && rec[3].includes("redirect_to="), JSON.stringify(rec));
    step("Forgot my password: asks for the recovery link with a redirect to the app");
    allErrors.push(...errors);
    await ctx.close();
  }

  // ---- 3) no company -> create mine ----
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "sin@x.com", "clave1234");
    await pg.waitForSelector("text=Todavía no tiene empresa");
    assert.ok(
      (await pg.locator("#nav-lateral .nav-item").count()) === 0 ||
        (await pg.evaluate(() => !document.body.classList.contains("listo")))
    );
    await pg.screenshot({ path: path.join(CAP, `${name}-login-sin-empresa.png`) });
    await pg.fill("#lg-empresa", "Mi Nueva SA");
    await pg.click("#lg-crear-ok");
    await pg.waitForSelector("body.listo");
    await expect(pg.locator("#vendedor-actual")).toContainText("Mi Nueva SA");
    assert.equal(await pg.evaluate(() => LP.permisos.actual().rol), "dueno");
    step("Without a company: offers to create one (or use a code); on creating it, enters as owner");
    allErrors.push(...errors);
    await ctx.close();
  }

  // ---- 4) two companies: choose ----
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "dos@x.com", "clave1234");
    await pg.waitForSelector(".lg-empresa");
    assert.equal(await pg.locator(".lg-empresa").count(), 2);
    await pg.screenshot({ path: path.join(CAP, `${name}-login-dos-empresas.png`) });
    await pg.locator(".lg-empresa", { hasText: "Empresa Dos" }).click();
    await pg.waitForSelector("body.listo");
    assert.ok(
      (await pg.evaluate(() => LP.permisos.actual().rol)) === "despacho" &&
        (await pg.evaluate(() => LP.permisos.actual().empresaId)) === "e-2"
    );
    assert.equal(
      await pg.evaluate(() => getComputedStyle(document.querySelector(".barra")!).backgroundColor),
      "rgb(11, 61, 46)"
    );
    assert.equal(await pg.evaluate(() => document.querySelector(".marca-nombre")!.textContent), "EMPRESA DOS");
    step("Two companies: asks to choose; enters with that company's role and with ITS brand (green bar, name)");
    allErrors.push(...errors);
    await ctx.close();
  }

  // ---- 5) each role sees its menu ----
  const expected: Record<string, string[]> = {
    "desp@x.com": [
      "Inicio",
      "Punto de Venta",
      "Ventas",
      "Clientes",
      "Catálogo",
      "Inventario",
      "Entregas",
      "Pagos y Cobros",
      "Configuración",
    ],
    "vende@x.com": ["Inicio", "Punto de Venta", "Ventas", "Clientes", "Catálogo"],
    "chofer@x.com": ["Entregas", "Pagos y Cobros"],
  };
  for (const [c, spec] of Object.entries(expected)) {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, c, "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    assert.deepEqual(await menu(pg), spec, c);
    if (c === "desp@x.com" || c === "vende@x.com") await realProduct(pg);
    if (c === "chofer@x.com") assert.equal(await pg.evaluate(() => location.hash), "#/entregas/chofer");
    if (c === "desp@x.com") {
      await pg.evaluate(() => {
        location.hash = "#/config";
      });
      await pg.waitForSelector("#contenido .cfg-nav a.cfg-nav-item[data-sec='empresa']");
      await pg.click("#contenido .cfg-nav a.cfg-nav-item[data-sec='empresa']");
      await pg.waitForSelector("#sec-empresa");
      const secs = await pg.evaluate(() =>
        [...document.querySelectorAll("#contenido .cfg-nav a.cfg-nav-item")].map((e) => e.textContent)
      );
      assert.ok(
        !secs.includes("Equipo") && !secs.includes("Mis datos") && secs.includes("Impresora"),
        JSON.stringify(secs)
      );
      // dispatch sells but does NOT edit the catalog: it views it without "Nuevo producto" or editable lines, and the product page sends it back to the catalog
      await pg.evaluate(() => {
        location.hash = "#/catalogo";
      });
      await pg.waitForSelector("#li-res .renglon-var");
      assert.ok(
        (await pg.locator("#contenido a[href='#/catalogo/nuevo']").count()) === 0 &&
          (await pg.locator("#li-res a.renglon-var").count()) === 0
      );
      assert.equal(await pg.locator("#contenido a[href='#/config/importar-productos']").count(), 0);
      const pid: string = await pg.evaluate(() => LP.datos.productos()[0].id);
      for (const route of ["#/catalogo/" + pid, "#/catalogo/nuevo", "#/config/importar-productos"]) {
        await pg.evaluate((r) => {
          location.hash = r;
        }, route);
        await pg.waitForTimeout(350);
        const hash = await pg.evaluate(() => location.hash);
        assert.ok(["#/catalogo", "#/config"].includes(hash), `${route} -> ${hash}`);
      }
      assert.equal(await pg.locator("#pf-var").count(), 0);
      // ...but it does sell: it enters the point of sale
      await pg.evaluate(() => {
        location.hash = "#/pos";
      });
      await pg.waitForTimeout(350);
      assert.equal(await pg.evaluate(() => location.hash), "#/pos");
      await pg.evaluate(() => {
        location.hash = "#/inventario";
      });
      await pg.waitForSelector("#ix-tabla");
      assert.ok(!(await pg.locator(".col-costo").first().isVisible()));
    }
    if (c === "vende@x.com") {
      await pg.evaluate(() => {
        location.hash = "#/catalogo";
      });
      await pg.waitForSelector("#li-res .renglon-var");
      assert.ok(
        (await pg.locator("#contenido a[href='#/catalogo/nuevo']").count()) === 0 &&
          (await pg.locator("#li-res a.renglon-var").count()) === 0
      );
      await pg.screenshot({ path: path.join(CAP, `${name}-login-vendedor.png`) });
    }
    step(`Rol ${c.split("@")[0]}: menú ${(await menu(pg)).join(", ")}`);
    allErrors.push(...errors);
    await ctx.close();
  }
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    const pid = await realProduct(pg);
    await pg.evaluate((p) => {
      location.hash = "#/catalogo/" + p;
    }, pid);
    await pg.waitForSelector("#pf-var .var-tarjeta");
    assert.ok((await pg.locator('#pf-var [data-k="costo"]').count()) > 0);
    await pg.evaluate(() => {
      location.hash = "#/config";
    });
    await pg.waitForSelector(".cfg-nav a[data-sec='equipo']");
    await pg.click(".cfg-nav a[data-sec='equipo']");
    await pg.waitForSelector("#sec-equipo");
    step("Owner: sees costs in the catalog and the Team section");
    allErrors.push(...errors);
    await ctx.close();
  }

  // ---- 6) salesperson: only their sales ----
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "vende@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await realProduct(pg);
    const mk = ([nameValue, user]: [string, string | null]) => {
      const D = LP.datos,
        p = D.productos().filter((p: any) => p.variantes.some((v: any) => !v.sinPrecio && v.precio > 0))[0],
        v = p.variantes.filter((v: any) => !v.sinPrecio && v.precio > 0)[0];
      const c = D.config();
      const prev = c.vendedorActual;
      c.vendedorActual = nameValue;
      D.guardarConfig(c);
      D.registrarVenta(
        {
          tipo: "venta",
          clienteId: "CL-0000",
          lineas: [{ productoId: p.id, varianteId: v.id, descripcion: "x", cajas: 1, precio: v.precio }],
        },
        { metodo: "Crédito" }
      );
      if (user) D.ventas()[D.ventas().length - 1].creadaPor = user; // the scope is per PERSON (creadaPor), not per salesperson name
      c.vendedorActual = prev;
      D.guardarConfig(c);
    };
    await pg.evaluate<void, [string, string | null]>(mk, ["Vera Vendedora", null]);
    await pg.evaluate<void, [string, string | null]>(mk, ["Otra Persona", "u-otra"]);
    await pg.evaluate<void, [string, string | null]>(mk, ["Vera Vendedora", "u-otra"]);
    assert.ok(
      (await pg.evaluate(() => LP.datos.ventas().length)) === 3 &&
        (await pg.evaluate(() => LP.permisos.ventas().length)) === 1
    );
    await pg.evaluate(() => {
      location.hash = "#/ventas";
    });
    await pg.waitForTimeout(400);
    assert.ok((await pg.locator("#contenido tr[data-id], #contenido .fila-lista").count()) >= 1);
    assert.ok(!(await pg.locator("#contenido").innerText()).includes("Otra Persona"));
    step("Salesperson: Sales shows only their own (1 of 3 on the device; not even someone else's with the same name)");
    // ---- 7) forbidden routes ----
    for (const [route, target] of [
      ["#/inventario", "#/inicio"],
      ["#/config", "#/inicio"],
      ["#/config/equipo", "#/inicio"],
      ["#/entregas", "#/inicio"],
      ["#/catalogo/nuevo", "#/catalogo"],
    ]) {
      await pg.evaluate((r) => {
        location.hash = r;
      }, route);
      await pg.waitForTimeout(350);
      assert.equal(await pg.evaluate(() => location.hash), target, route);
      // (the Python also carried a dead `expect(...) if False else None` here: it never ran, so it is not ported)
    }
    step(
      "Salesperson: typing #/inventario, #/config, #/config/equipo, #/entregas or #/catalogo/nuevo by hand sends them back to their screen"
    );
    allErrors.push(...errors);
    await ctx.close();
  }
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "chofer@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    for (const [route, target] of [
      ["#/inicio", "#/entregas/chofer"],
      ["#/pos", "#/entregas/chofer"],
      ["#/ventas", "#/entregas/chofer"],
    ]) {
      await pg.evaluate((r) => {
        location.hash = r;
      }, route);
      await pg.waitForTimeout(350);
      assert.equal(await pg.evaluate(() => location.hash), target, route);
    }
    await pg.evaluate(() => {
      location.hash = "#/pagos";
    });
    await pg.waitForTimeout(300);
    assert.equal(await pg.evaluate(() => location.hash), "#/pagos");
    step("Driver: only Deliveries (driver mode) and Payments; everything else sends them back to Deliveries");
    allErrors.push(...errors);
    await ctx.close();
  }
  {
    const { ctx, pg, errores: errors } = await newSession(nav, fake);
    await signIn(pg, url, "desp@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/config/equipo";
    });
    await pg.waitForTimeout(350);
    assert.equal(await pg.evaluate(() => location.hash), "#/config");
    await pg.evaluate(() => {
      location.hash = "#/config/respaldo";
    });
    await pg.waitForTimeout(350);
    assert.equal(await pg.evaluate(() => location.hash), "#/config");
    step("Dispatch: #/config/equipo and #/config/respaldo send them back to Settings");
    allErrors.push(...errors);
    await ctx.close();
  }

  // ---- 8) invitation by signed-in email ----
  {
    const fakeInv = new FakeServer(
      {
        "nuevo@x.com": { clave: "clave1234", nombre: "Nuevo Nombre" },
        "libre@x.com": { clave: "clave1234", nombre: "Libre" },
        "dos@x.com": { clave: "clave1234", nombre: "Dos Empresas" },
      },
      {
        "dos@x.com": [
          { empresa_id: "e-a", empresa: "Empresa A", rol: "dueno", marca: {} },
          { empresa_id: "e-b", empresa: "Empresa B", rol: "dueno", marca: {} },
        ],
      }
    );
    const idOne = fakeInv.invitar("nuevo@x.com", "e-1", "Empresa Uno", "p-vendedor", "Vendedor");
    const idTwo = fakeInv.invitar("nuevo@x.com", "e-9", "Empresa Nueve", "p-chofer", "Chofer");
    fakeInv.invitar("dos@x.com", "e-c", "Empresa C", "p-despacho", "Despacho");
    // a) a signed-in user without company and with two pending invitations: one card each, decline removes one, accept enters
    {
      const { ctx, pg, errores: errors } = await newSession(nav, fakeInv);
      await pg.goto(url);
      assert.equal(await pg.locator("#lg-invitacion").count(), 0, "no 'I have an invitation' button");
      await pg.waitForSelector("#lg-correo");
      await pg.fill("#lg-correo", "nuevo@x.com");
      await pg.fill("#lg-clave", "clave1234");
      await pg.click("#lg-entrar");
      await pg.waitForSelector(".lg-invitacion-tarjeta");
      assert.equal(await pg.locator(".lg-invitacion-tarjeta").count(), 2);
      assert.equal(await pg.locator("#lg-codigo, #lg-unir").count(), 0, "no code field");
      await expect(pg.locator(`[data-invitacion="${idOne}"]`)).toContainText("Empresa Uno lo invitó como Vendedor");
      await expect(pg.locator(`[data-invitacion="${idOne}"]`)).toContainText("Invitado por Dora Dueña");
      await expect(pg.locator("#lg-empresa")).toHaveCount(1); // creating a company is still offered
      await pg.screenshot({ path: path.join(CAP, `${name}-login-invitacion.png`) });
      // decline the second one
      await pg.locator(`[data-invitacion="${idTwo}"] button`, { hasText: "Rechazar" }).click();
      await pg.waitForFunction(() => document.querySelectorAll(".lg-invitacion-tarjeta").length === 1);
      assert.equal(fakeInv.invitaciones[idTwo], undefined);
      assert.equal(fakeInv.llamadas.filter((c) => c[1].endsWith("routero_rechazar_invitacion")).at(-1)![2].p_id, idTwo);
      // accept the first one: membership by id, lands in that company
      await pg.locator(`[data-invitacion="${idOne}"] button`, { hasText: "Unirme a la empresa" }).click();
      await pg.waitForSelector("body.listo");
      assert.equal(fakeInv.llamadas.filter((c) => c[1].endsWith("routero_aceptar_invitacion")).at(-1)![2].p_id, idOne);
      assert.ok(
        (await pg.evaluate(() => LP.permisos.actual().rol)) === "vendedor" &&
          (await pg.evaluate(() => LP.login.sesion().empresaId)) === "e-1" &&
          JSON.stringify((await menu(pg)).slice(0, 2)) === JSON.stringify(["Inicio", "Punto de Venta"])
      );
      assert.equal(fakeInv.invitaciones[idOne], undefined);
      step(
        'Email invitation: whoever enters without a company sees a card per invitation ("<company> invited you as <profile>"), with no code; Decline removes it; Join the company calls routero_aceptar_invitacion({p_id}) and enters as a salesperson'
      );
      allErrors.push(...errors);
      await ctx.close();
    }
    // b) the same address signs in later: nothing left to show (declined and accepted ones are gone)
    {
      const { ctx, pg, errores: errors } = await newSession(nav, fakeInv);
      await pg.goto(url);
      await pg.waitForSelector("#lg-correo");
      await pg.fill("#lg-correo", "libre@x.com");
      await pg.fill("#lg-clave", "clave1234");
      await pg.click("#lg-entrar");
      await pg.waitForSelector("#lg-empresa");
      assert.equal(await pg.locator(".lg-invitacion-tarjeta").count(), 0, "sin invitaciones no aparece nada");
      assert.equal(await pg.locator("#lg-codigo, #lg-unir, #lg-invitacion").count(), 0);
      assert.ok(fakeInv.llamadas.some((c) => c[1].endsWith("routero_invitaciones_pendientes")));
      step(
        "Email invitation: a person without invitations sees no cards or code field; they can still create their company"
      );
      allErrors.push(...errors);
      await ctx.close();
    }
    // c) on the company chooser the card is shown too; accepting goes straight to the accepted company
    {
      const { ctx, pg, errores: errors } = await newSession(nav, fakeInv);
      await pg.goto(url);
      await pg.waitForSelector("#lg-correo");
      await pg.fill("#lg-correo", "dos@x.com");
      await pg.fill("#lg-clave", "clave1234");
      await pg.click("#lg-entrar");
      await pg.waitForSelector(".lg-empresa");
      assert.equal(await pg.locator(".lg-empresa").count(), 2);
      await expect(pg.locator(".lg-invitacion-tarjeta")).toContainText("Empresa C lo invitó como Despacho");
      await pg.locator(".lg-invitacion-tarjeta button", { hasText: "Unirme a la empresa" }).click();
      await pg.waitForSelector("body.listo");
      assert.equal(await pg.evaluate(() => LP.login.sesion().empresaId), "e-c");
      step("Email invitation: the card also appears in the company picker and accepting enters that company directly");
      allErrors.push(...errors);
      await ctx.close();
    }
    // e) "Create account" of someone who was invited: only the user is created and the card waits on the no-company screen
    {
      fakeInv.invitar("recien@x.com", "e-r", "Empresa Recien", "p-despacho", "Despacho");
      const { ctx, pg, errores: errors } = await newSession(nav, fakeInv);
      await pg.goto(url);
      await pg.waitForSelector("#lg-crear");
      await pg.click("#lg-crear");
      await createAccount(pg, "recien@x.com", "clave1234");
      await pg.waitForSelector(".lg-invitacion-tarjeta");
      assert.equal(
        fakeInv.llamadas.filter((c) => c[1].endsWith("routero_crear_empresa")).length,
        0,
        "no company was created"
      );
      assert.equal(await pg.locator("#lg-empresa").count(), 1, "the create-company form stays available");
      await expect(pg.locator(".lg-invitacion-tarjeta")).toContainText("Empresa Recien lo invitó como Despacho");
      await pg.locator(".lg-invitacion-tarjeta button.btn-primario").click();
      await pg.waitForSelector("body.listo");
      assert.equal(await pg.evaluate(() => LP.login.sesion().empresaId), "e-r");
      assert.equal(fakeInv.llamadas.filter((c) => c[1].endsWith("routero_crear_empresa")).length, 0);
      step(
        "Create an account after being invited: only the user is created, the invitation card appears, it is accepted without creating a company or using the trial"
      );
      allErrors.push(...errors);
      await ctx.close();
    }
    // f) a person who already has one company and gets invited: notice on the home screen, "Ver" opens the chooser with the card
    {
      fakeInv.usuarios["uno@x.com"] = { clave: "clave1234", nombre: "Uno" };
      fakeInv.membresias["uno@x.com"] = [{ empresa_id: "e-u", empresa: "Empresa Propia", rol: "dueno", marca: {} }];
      fakeInv.invitar("uno@x.com", "e-z", "Empresa Zeta", "p-vendedor", "Vendedor");
      const { ctx, pg, errores: errors } = await newSession(nav, fakeInv);
      await pg.goto(url);
      await pg.waitForSelector("#lg-correo");
      await pg.fill("#lg-correo", "uno@x.com");
      await pg.fill("#lg-clave", "clave1234");
      await pg.click("#lg-entrar");
      await pg.waitForSelector("body.listo");
      assert.equal(await pg.evaluate(() => LP.login.sesion().empresaId), "e-u", "enters its own company first");
      await pg.waitForSelector("#lg-aviso-invitacion");
      await expect(pg.locator("#lg-aviso-invitacion")).toContainText("Tiene una invitación de Empresa Zeta");
      assert.equal(
        fakeInv.llamadas.filter((c) => c[1].endsWith("routero_invitaciones_pendientes") && c[3].includes(HOST))
          .length >= 1,
        true
      );
      await pg.locator("#lg-aviso-invitacion button", { hasText: "Ver" }).click();
      await pg.waitForSelector(".lg-invitacion-tarjeta");
      assert.equal(await pg.locator(".lg-empresa").count(), 1);
      assert.equal(await pg.locator("#lg-aviso-invitacion").count(), 0);
      await pg.locator(".lg-invitacion-tarjeta button.btn-primario").click();
      await pg.waitForFunction(
        () => LP.login.sesion() && LP.login.sesion().empresaId === "e-z" && !document.getElementById("login")
      );
      assert.equal(await pg.locator("#lg-aviso-invitacion").count(), 0, "nothing left to announce");
      const n = fakeInv.llamadas.filter((c) => c[1].endsWith("routero_invitaciones_pendientes")).length;
      await pg.waitForTimeout(1500);
      assert.equal(
        fakeInv.llamadas.filter((c) => c[1].endsWith("routero_invitaciones_pendientes")).length,
        n,
        "no polling"
      );
      step(
        "One company and one invitation: opening the company shows the notice 'Tiene una invitación de …' with View; View opens the picker with the card and accepting enters the new company; no polling"
      );
      allErrors.push(...errors);
      await ctx.close();
    }
    // d) the old link does nothing: #/invitacion/<code> and ?invitacion= are ignored (no code screen)
    {
      const { ctx, pg, errores: errors } = await newSession(nav, fakeInv);
      await pg.goto(url + "?invitacion=ABCD1234EFGH5678#/invitacion/ABCD1234EFGH5678");
      await pg.waitForSelector("#lg-correo");
      assert.equal(await pg.locator("#lg-codigo, #lg-unir, #lg-aceptar").count(), 0);
      step("Email invitation: the old link with a code no longer opens anything special (normal sign-in screen)");
      allErrors.push(...errors);
      await ctx.close();
    }
  }

  // ---- 9) off: without ROUTERO ----
  {
    const { ctx, pg } = await newSession(nav, fake, "window.LP_SIN_LOGIN = false; window.ROUTERO = null;");
    await pg.goto(url);
    await pg.waitForSelector("body.listo");
    assert.ok(
      (await pg.evaluate(() => LP.login.activo)) === false &&
        (await pg.locator("#login").count()) === 0 &&
        (await pg.locator("#nav-lateral .nav-item").count()) === 9
    );
    assert.ok(
      (await pg.evaluate(() => LP.permisos.actual())) == null && (await pg.locator("#btn-salir").count()) === 0
    );
    step("Without ROUTERO configured: the app works as always (no login, everything allowed)");
    await ctx.close();
  }
  // ---- 10) "Confirm email" ON: no session after sign-up -> resend the confirmation email ----
  allErrors.push(...(await resendEmail(name, url, nav, step)));

  // ---- 11) CAPTCHA (Cloudflare Turnstile) on ----
  allErrors.push(...(await captcha(url, nav, step)));
  assert.ok(!fake.externas.length, `peticiones fuera del servidor falso: ${JSON.stringify(fake.externas.slice(0, 5))}`);
  assert.ok(!fake.llamadas.some((c) => !c[3].includes(HOST)));
  step(`${fake.llamadas.length} llamadas a Supabase, todas interceptadas; 0 peticiones a otros servidores`);
  assert.ok(!allErrors.length, `Errores de consola: ${JSON.stringify(allErrors.slice(0, 5))}`);
  step("0 errores de consola");
}

export async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(APP_ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--no-sandbox"],
  });
  try {
    for (const c of which) {
      console.log(`\n== login: ${routes[c]} ==`);
      try {
        await run(c, "file://" + routes[c], nav);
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
