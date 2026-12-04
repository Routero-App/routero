/*
  pruebas/recorrido/recorrido_routero.mts — Step-by-step walkthrough against a REAL Supabase project (sign-up, company,
  catalog sync, team invitations). Never run against production. Environment:
    ROUTERO_SUPABASE_URL, ROUTERO_SUPABASE_KEY   the test project (publishable key)
    WT_EMAIL / WT_PASS                           the throwaway owner account
    WT_EMAIL2 / WT_PASS2                         the throwaway invited account
    WT_FASE                                      1 = sign up · 2 = owner flow (after the email is confirmed) · 3 = invited person
    WT_CODIGO                                    phase 3: invitation code from phase 2
  Output: pruebas/capturas/recorrido/RECORRIDO_ROUTERO_<fase>.md
*/
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { servidorEstatico } from "../ayuda_servidor.mts";
import { rutaIndex, RAIZ_INDEX } from "../ayuda_pagina.mts";
import { Recorrido, controles, SALIDA } from "./_base.mts";

const URL_SB = process.env.ROUTERO_SUPABASE_URL!,
  KEY = process.env.ROUTERO_SUPABASE_KEY!;
if (!URL_SB || !KEY || !/^sb_publishable_/.test(KEY))
  throw new Error("set ROUTERO_SUPABASE_URL and a publishable ROUTERO_SUPABASE_KEY");
const FASE = process.env.WT_FASE || "1";
const EMAIL = process.env.WT_EMAIL!,
  PASS = process.env.WT_PASS!,
  EMAIL2 = process.env.WT_EMAIL2 || "",
  PASS2 = process.env.WT_PASS2 || "";
rutaIndex();
const s = await servidorEstatico(RAIZ_INDEX);
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const nav = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: "127.0.0.1,localhost" } } : {});
const ctx = await nav.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
await ctx.addInitScript(
  `if (window.ROUTERO === undefined) window.ROUTERO = { url: ${JSON.stringify(URL_SB)}, publishableKey: ${JSON.stringify(KEY)} };`
);
const pg = await ctx.newPage();
pg.setDefaultTimeout(8000);
const R = new Recorrido(pg, "routero-" + FASE);
const DEBUG = !!process.env.RECORRIDO_DEBUG;
const dump = async (t: string) => {
  if (DEBUG) console.log("--- " + t + "\n" + (await controles(pg)));
};
const texto = async (sel = "main") => (await pg.innerText(sel)).replace(/\s+/g, " ").trim();
const clic = async (sel: string) => {
  await pg.evaluate((q) => {
    const e = document.querySelector(q) as HTMLElement | null;
    if (!e) throw new Error("no element " + q);
    e.click();
  }, sel);
};
const ir = async (ruta: string) => {
  if (pg.url().endsWith("#/" + ruta)) {
    await pg.evaluate(() => {
      location.hash = "#/inicio";
    });
    await pg.waitForTimeout(250);
  }
  await pg.evaluate((h) => {
    location.hash = h;
  }, "#/" + ruta);
  await pg.waitForTimeout(900);
};
const login = async () => (await pg.innerText("#login").catch(() => "")).replace(/\s+/g, " ").trim();
const mensaje = async () =>
  await pg
    .$$eval("#login #lg-error, #login .error, #login [role=alert], #login .legal-error, #login .texto-error", (es) =>
      es
        .map((e) => (e.textContent || "").trim())
        .filter(Boolean)
        .join(" | ")
    )
    .catch(() => "");
const red: string[] = [];
pg.on("response", (r) => {
  const u = r.url();
  if (u.includes("supabase.co"))
    red.push(`${r.request().method()} ${r.status()} ${u.replace(URL_SB, "")}`.slice(0, 140));
});
const redDesde = (i: number) => red.slice(i);
const leer = async (sql: string) => fs.appendFileSync(path.join(SALIDA, "SQL_PENDIENTE.txt"), sql + "\n");

await R.paso("Open the app (Routero mode)", "Open the app with the test project configured", async () => {
  await pg.goto(s.url);
  await pg.waitForSelector("#lg-correo", { timeout: 15000 });
  await R.enganchar();
  await dump("login");
  return "Login screen: " + (await login()).slice(0, 240);
});

if (FASE === "1") {
  await R.paso(
    "Sign in with an unknown account",
    "Type an email that does not exist and a password, press Sign in",
    async () => {
      await pg.fill("#lg-correo", "nobody-" + Date.now() + "@example.com");
      await pg.fill("#lg-clave", "wrongpass123");
      await clic("#lg-entrar");
      await pg.waitForTimeout(2500);
      return "Message: " + (await mensaje());
    }
  );
  await R.paso("Create account — tab", "Press the “Create account” tab", async () => {
    await clic("#lg-crear");
    await pg.waitForTimeout(400);
    await dump("crear");
    return (await login()).slice(0, 300);
  });
  await R.paso(
    "Create account — short password",
    "Fill company, name, email and a 5-letter password; press Create",
    async () => {
      await pg.fill("#lg-empresa", "Walkthrough Test");
      await pg.fill("#lg-nombre", "Walkthrough Owner");
      await pg.fill("#lg-correo", EMAIL);
      await pg.fill("#lg-clave", "abc12");
      await clic("#lg-crear-ok");
      await pg.waitForTimeout(500);
      const sinLegal = await mensaje();
      const cajas = pg.locator("#login input[type=checkbox]");
      const n = await cajas.count();
      for (let k = 0; k < n; k++) await cajas.nth(k).check();
      await clic("#lg-crear-ok");
      await pg.waitForTimeout(500);
      return (
        "Without ticking Terms/Privacy: “" +
        sinLegal +
        "” · with both ticked and a 5-letter password: “" +
        (await mensaje()) +
        "”"
      );
    }
  );
  await R.paso("Create account — real", "Same form with a proper password; press Create", async () => {
    const i = red.length;
    await pg.fill("#lg-clave", PASS);
    await clic("#lg-crear-ok");
    await pg.waitForTimeout(4000);
    await dump("tras crear");
    return "Screen: " + (await login()).slice(0, 300) + " · requests: " + JSON.stringify(redDesde(i));
  });
  await R.paso(
    "Sign in before confirming the email",
    "Go back, sign in with the new account before clicking the email link",
    async () => {
      await clic("#lg-volver").catch(() => {});
      await pg.waitForTimeout(300);
      await pg.fill("#lg-correo", EMAIL);
      await pg.fill("#lg-clave", PASS);
      await clic("#lg-entrar");
      await pg.waitForTimeout(3000);
      await dump("sin confirmar");
      return "Message: " + (await mensaje()) + " · screen: " + (await login()).slice(0, 200);
    }
  );
}

if (FASE === "2") {
  await R.paso("Sign in (email confirmed)", "Email + password, Sign in", async () => {
    const i = red.length;
    await pg.fill("#lg-correo", EMAIL);
    await pg.fill("#lg-clave", PASS);
    await clic("#lg-entrar");
    await pg.waitForTimeout(5000);
    await dump("tras entrar");
    return (
      "Screen: " +
      ((await login()) || "(login overlay gone) " + (await texto()).slice(0, 200)).slice(0, 320) +
      " · requests: " +
      JSON.stringify(redDesde(i).slice(0, 12))
    );
  });
  await R.paso("Legal acceptance", "If Terms/Privacy are asked, tick both and accept", async () => {
    const cajas = pg.locator("#capa-modales input[type=checkbox], #login input[type=checkbox]");
    const n = await cajas.count();
    for (let k = 0; k < n; k++)
      await cajas
        .nth(k)
        .check()
        .catch(() => {});
    await clic("#lg-aceptar").catch(() => {});
    await pg.waitForTimeout(3000);
    await dump("tras legal");
    return (
      n + " checkboxes · screen: " + ((await login()) || "(in the app) " + (await texto()).slice(0, 200)).slice(0, 300)
    );
  });
  await R.paso(
    "Company after sign-up in another tab",
    "The company name typed at sign-up lived in that tab; see what this new tab offers",
    async () => {
      await dump("empresa");
      return ((await login()) || "(in the app) " + (await texto()).slice(0, 300)).slice(0, 400);
    }
  );
  await R.paso("Create the company if asked", "Type “Walkthrough Test” and confirm", async () => {
    const campo = pg.locator("#lg-empresa");
    if (await campo.count()) {
      await campo.fill("Walkthrough Test");
      await clic("#lg-crear-ok");
      await pg.waitForTimeout(5000);
    }
    await dump("tras empresa");
    return ((await login()) || "(in the app) " + (await texto()).slice(0, 300)).slice(0, 400);
  });
  await R.paso(
    "First-run wizard (online)",
    "Beverage distributor → name → modules → Start empty → Finish",
    async () => {
      if (!(await pg.locator("#as-sig").count())) return "No wizard shown";
      await clic("#as-tipo-bebidas");
      await clic("#as-sig");
      await pg.waitForTimeout(300);
      if (await pg.locator("#as-nombre").count()) {
        const v = await pg.inputValue("#as-nombre");
        if (!v) await pg.fill("#as-nombre", "Walkthrough Test");
        await clic("#as-sig");
        await pg.waitForTimeout(300);
      }
      await clic("#as-sig");
      await pg.waitForTimeout(300);
      await clic("#as-op-vacio").catch(() => {});
      await clic("#as-sig");
      await pg.waitForTimeout(2500);
      return (
        "Title: " +
        (await pg.title()) +
        " · chip: " +
        (await texto("#chip-sync, .chip-sync, [class*=chip]").catch(() => ""))
      );
    }
  );
  await R.paso(
    "Catalog — product with two packs (online)",
    "New product “Cola Sync”, Add a pack ×2, fill both, Save",
    async () => {
      const i = red.length;
      await ir("catalogo/nuevo");
      await pg.fill("#pf-nombre", "Cola Sync");
      await clic('[data-a="agregar-una"]');
      await clic('[data-a="agregar-una"]');
      const f = (k: number, c: string, v: string) => pg.fill(`#pf-var [data-i="${k}"][data-k="${c}"]`, v);
      await f(0, "tamano", "12 oz");
      await f(0, "sabor", "Original");
      await f(0, "precio", "10");
      await f(1, "tamano", "12 oz");
      await f(1, "sabor", "Cherry");
      await f(1, "precio", "11");
      await clic('[data-a="guardar"]');
      await pg.waitForTimeout(4000);
      return "Route: " + pg.url().replace(/^.*#/, "#") + " · requests: " + JSON.stringify(redDesde(i));
    }
  );
  await R.paso(
    "Catalog — product by combinations (online)",
    "New product “Agua Sync”, sizes 500 ml/1 L × flavors Natural/Lemon, Create combinations, prices, Save",
    async () => {
      const i = red.length;
      await ir("catalogo/nuevo");
      await pg.fill("#pf-nombre", "Agua Sync");
      const tam = pg.locator('main input[aria-label="Add size"]');
      const sab = pg.locator('main input[aria-label="Add flavor"]');
      for (const t of ["500 ml", "1 L"]) {
        await tam.fill(t);
        await tam.press("Enter");
      }
      for (const x of ["Natural", "Lemon"]) {
        await sab.fill(x);
        await sab.press("Enter");
      }
      await clic('[data-a="combinar"]');
      await pg.waitForTimeout(200);
      const precios = pg.locator('#pf-var [data-k="precio"]');
      const n = await precios.count();
      for (let k = 0; k < n; k++) await precios.nth(k).fill(String(5 + k));
      await clic('[data-a="guardar"]');
      await pg.waitForTimeout(4000);
      return n + " packs · route: " + pg.url().replace(/^.*#/, "#") + " · requests: " + JSON.stringify(redDesde(i));
    }
  );
  await R.paso("Reload — does the catalog come back from the server?", "Reload the tab and open Catalog", async () => {
    await pg.reload();
    await pg.waitForTimeout(6000);
    await dump("tras recargar");
    if (await pg.locator("#lg-correo").count())
      return "Asked to sign in again after reload: " + (await login()).slice(0, 200);
    await ir("catalogo");
    return (
      (await texto()).slice(0, 260) +
      " · products in memory: " +
      JSON.stringify(
        await pg.evaluate(() =>
          (window as any).LP.datos.productos().map((p: any) => p.nombre + ":" + p.variantes.length)
        )
      )
    );
  });
  await R.paso("Settings → Team", "Open Settings → Team", async () => {
    await ir("config/equipo");
    await pg.waitForTimeout(1500);
    await dump("equipo");
    return (await texto("#cfg-panel-host")).slice(0, 400);
  });
  await R.paso("Team — invite with an invalid email", "Type “notanemail” and press Invite", async () => {
    await pg.fill("#eq-correo", "notanemail");
    await clic("#eq-invitar");
    await pg.waitForTimeout(500);
    return "Message: " + (await texto("#eq-error").catch(() => ""));
  });
  await R.paso(
    "Team — invite the second person",
    "Type the second email, choose the Despacho profile, press Invite",
    async () => {
      const i = red.length;
      await pg.fill("#eq-correo", EMAIL2);
      const opciones = await pg.$$eval("#eq-perfil option", (os) =>
        os.map((o) => o.textContent + "=" + (o as HTMLOptionElement).value)
      );
      const desp = opciones.find((o) => /despacho|dispatch/i.test(o));
      if (desp) await pg.selectOption("#eq-perfil", desp.split("=")[1]);
      await clic("#eq-invitar");
      await pg.waitForTimeout(4000);
      await dump("tras invitar");
      const codigo = await texto("#eq-codigo").catch(() => "");
      fs.writeFileSync(path.join(SALIDA, "CODIGO_INVITACION.txt"), codigo);
      return (
        "Profiles offered: " +
        JSON.stringify(opciones) +
        " · modal: " +
        (await texto("#capa-modales").catch(() => "")).slice(0, 300) +
        " · code saved · requests: " +
        JSON.stringify(redDesde(i)) +
        " · error box: " +
        (await texto("#eq-error").catch(() => ""))
      );
    }
  );
  await R.paso("Team — list after inviting", "Close the dialog and look at the Team list", async () => {
    await pg.evaluate(() => {
      const b = [...document.querySelectorAll("#capa-modales button")].pop() as HTMLElement;
      b && b.click();
    });
    await pg.waitForTimeout(1500);
    return (await texto("#cfg-panel-host")).slice(0, 500);
  });
  await R.paso("Sign out", "Settings → Account → Sign out (or the sidebar button)", async () => {
    await clic("#lg-salir").catch(async () => {
      await ir("config/cuenta");
      await clic('[data-a="salir"], #btn-salir').catch(() => {});
    });
    await pg.waitForTimeout(2500);
    return (
      (await login()).slice(0, 200) +
      " · sessionStorage keys: " +
      JSON.stringify(await pg.evaluate(() => Object.keys(sessionStorage))) +
      " · localStorage keys: " +
      JSON.stringify(await pg.evaluate(() => Object.keys(localStorage)))
    );
  });
}

if (FASE === "3") {
  const CODIGO = process.env.WT_CODIGO!;
  await R.paso(
    "Open the invitation link",
    "Open #/invitacion/<code> as the invited person (no account yet)",
    async () => {
      await pg.goto("about:blank");
      await pg.goto(s.url + "#/invitacion/" + CODIGO);
      await pg.waitForTimeout(2500);
      await R.enganchar();
      await dump("invitacion");
      return (await login()).slice(0, 300);
    }
  );
  await R.paso("Join — new account", "Name, second email, password, press Join", async () => {
    const i = red.length;
    await pg.fill("#lg-nombre", "Walkthrough Dispatch");
    await pg.fill("#lg-correo", EMAIL2);
    await pg.fill("#lg-clave", PASS2);
    await clic("#lg-unir");
    await pg.waitForTimeout(600);
    const sinLegal = await mensaje();
    const cajas = pg.locator("#login input[type=checkbox]:not(#lg-ya)");
    const n = await cajas.count();
    for (let k = 0; k < n; k++) await cajas.nth(k).check();
    await clic("#lg-unir");
    await pg.waitForTimeout(6000);
    await dump("tras unir");
    return (
      "Join without ticking Terms/Privacy: “" +
      sinLegal +
      "” · after ticking: " +
      ((await login()) || "(in the app) " + (await texto()).slice(0, 240)).slice(0, 320) +
      " · title: " +
      (await pg.title()) +
      " · menu: " +
      JSON.stringify(
        await pg.evaluate(() => [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent))
      ) +
      " · requests: " +
      JSON.stringify(redDesde(i))
    );
  });
}

if (FASE === "4") {
  const CODIGO = process.env.WT_CODIGO!;
  await R.paso(
    "Invited person signs in after confirming (plain sign-in, no code)",
    "Email 2 + password, Sign in",
    async () => {
      const i = red.length;
      await pg.fill("#lg-correo", EMAIL2);
      await pg.fill("#lg-clave", PASS2);
      await clic("#lg-entrar");
      await pg.waitForTimeout(4000);
      await dump("entrar 2");
      const cajas = pg.locator("#capa-modales input[type=checkbox], #login input[type=checkbox]");
      const n = await cajas.count();
      for (let k = 0; k < n; k++)
        await cajas
          .nth(k)
          .check()
          .catch(() => {});
      await clic("#lg-aceptar").catch(() => {});
      await pg.waitForTimeout(3000);
      await dump("tras legal 2");
      return (
        "Screen: " +
        ((await login()) || "(in the app) " + (await texto()).slice(0, 200)).slice(0, 320) +
        " · requests: " +
        JSON.stringify(redDesde(i).slice(0, 10))
      );
    }
  );
  await R.paso(
    "Invited person uses the code",
    "Open #/invitacion/<code>, tick “I already have an account”, email 2 + password, Join",
    async () => {
      const i = red.length;
      await pg.goto("about:blank");
      await pg.goto(s.url + "#/invitacion/" + CODIGO);
      await pg.waitForTimeout(2500);
      await R.enganchar();
      if (await pg.locator("#lg-ya").count()) {
        await pg.check("#lg-ya");
        await pg.fill("#lg-correo", EMAIL2);
        await pg.fill("#lg-clave", PASS2);
        await clic("#lg-unir");
        await pg.waitForTimeout(4000);
      }
      const cajas = pg.locator("#capa-modales input[type=checkbox], #login input[type=checkbox]");
      const n = await cajas.count();
      for (let k = 0; k < n; k++)
        await cajas
          .nth(k)
          .check()
          .catch(() => {});
      await clic("#lg-aceptar").catch(() => {});
      await pg.waitForTimeout(4000);
      await dump("tras codigo");
      return (
        "Screen: " +
        ((await login()) || "(in the app) " + (await texto()).slice(0, 240)).slice(0, 360) +
        " · title: " +
        (await pg.title()) +
        " · menu: " +
        JSON.stringify(
          await pg.evaluate(() =>
            [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent)
          )
        ) +
        " · requests: " +
        JSON.stringify(redDesde(i).slice(0, 12))
      );
    }
  );
  await R.paso("Invited person — catalog is read-only?", "Open Catalog as Despacho", async () => {
    await ir("catalogo");
    return (
      (await texto()).slice(0, 300) +
      " · New product button present: " +
      ((await pg.locator('main a[href="#/catalogo/nuevo"]').count()) > 0)
    );
  });
}

if (FASE === "5") {
  await R.paso("Sign in", "Owner signs in", async () => {
    await pg.fill("#lg-correo", EMAIL);
    await pg.fill("#lg-clave", PASS);
    await clic("#lg-entrar");
    await pg.waitForTimeout(6000);
    return (await texto()).slice(0, 120);
  });
  const NOMBRE5 = "Cliente Completo " + Date.now();
  const leerCliente = () =>
    pg.evaluate((n) => {
      const c = (window as any).LP.datos.clientes().find((x: any) => x.nombre === n);
      return (
        c && {
          tipo: c.tipo,
          estado: c.estadoCliente,
          contacto: c.contacto,
          email: c.email,
          cp: c.cp,
          formaPago: c.formaPago,
          frecuencia: c.frecuencia,
          notas: c.notas,
        }
      );
    }, NOMBRE5);
  await R.paso(
    "Customer with every field, then reload",
    "New customer with type, status New, contact, email, address, ZIP, payment Credit, frequency, notes; save; reload; read it back",
    async () => {
      const i = red.length;
      await ir("clientes/nuevo");
      await pg.fill("#cf-nombre", NOMBRE5);
      await pg.selectOption("#cf-tipo", { index: 1 });
      await pg.selectOption("#cf-estadoCliente", { label: "New" });
      await pg.fill("#cf-contacto", "Ana Contacto");
      await pg.fill("#cf-telefono", "973-555-" + String(Date.now() % 10000).padStart(4, "0")); // unique: a repeated phone opens the "seems to exist already" dialog
      await pg.fill("#cf-email", "ana@example.com");
      await pg.fill("#cf-direccion", "5 Broad St");
      await pg.fill("#cf-cp", "07102");
      await pg.selectOption("#cf-formaPago", { index: 2 });
      await pg.selectOption("#cf-frecuencia", { index: 1 });
      await pg.fill("#cf-notas", "Back door");
      await pg.click("#cf-guardar");
      await pg.waitForTimeout(800);
      // the duplicate check (same phone/address as an earlier walkthrough customer) asks "Save anyway?": accept it
      await pg.evaluate(() => {
        const b = [...document.querySelectorAll("#capa-modales button")].find((x) =>
          /save anyway/i.test(x.textContent || "")
        ) as HTMLElement | undefined;
        b && b.click();
      });
      await pg.waitForTimeout(3000);
      const antes = await leerCliente();
      const enviado = redDesde(i).filter((x) => /aplicar/.test(x));
      await pg.reload();
      await pg.waitForTimeout(7000);
      return (
        "Before reload: " +
        JSON.stringify(antes) +
        " · sent: " +
        JSON.stringify(enviado) +
        " · AFTER RELOAD: " +
        JSON.stringify(await leerCliente())
      );
    }
  );
  await R.paso(
    "Company settings: taxes and a sales rep, then reload",
    "Settings → Taxes: charge sales tax 6.625 %, Save; Settings → Sales reps: add Pedro; reload; read the config back",
    async () => {
      const i = red.length;
      await ir("config/impuestos");
      await pg.check("#cx-iva");
      await pg.fill("#cx-ivap", "6.625");
      await clic("#cfg-panel-host [data-g]");
      await pg.waitForTimeout(1500);
      await ir("config/vendedores");
      await pg.fill("#cv-nuevo", "Pedro " + Date.now());
      await clic("#cfg-panel-host [data-agregar]");
      await pg.waitForTimeout(2500);
      const leer = () =>
        pg.evaluate(() => {
          const c = (window as any).LP.datos.config();
          return {
            ivaPct: c.impuestos && c.impuestos.ivaPct,
            ivaActivo: c.impuestos && c.impuestos.ivaActivo,
            vendedores: c.vendedores,
          };
        });
      const antes = await leer();
      const enviado = redDesde(i).filter((x) => /aplicar/.test(x));
      await pg.reload();
      await pg.waitForTimeout(7000);
      return (
        "Before reload: " +
        JSON.stringify(antes) +
        " · sent: " +
        JSON.stringify(enviado) +
        " · AFTER RELOAD: " +
        JSON.stringify(await leer())
      );
    }
  );
}

R.guardar(
  `RECORRIDO_ROUTERO_${FASE}.md`,
  `# Routero — walkthrough against the test Supabase project (phase ${FASE})\n\nGenerated by \`pruebas/recorrido/recorrido_routero.mts\`.`
);
fs.writeFileSync(path.join(SALIDA, `RED_${FASE}.txt`), red.join("\n"));
await nav.close();
await s.cerrar();
