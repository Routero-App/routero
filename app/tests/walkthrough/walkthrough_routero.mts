/*
  tests/walkthrough/walkthrough_routero.mts — Step-by-step walkthrough against a REAL Supabase project (sign-up, company,
  catalog sync, team invitations). Never run against production. Environment:
    ROUTERO_SUPABASE_URL, ROUTERO_SUPABASE_KEY   the test project (publishable key)
    WT_EMAIL / WT_PASS                           the throwaway owner account
    WT_EMAIL2 / WT_PASS2                         the throwaway invited account
    WT_FASE                                      1 = sign up · 2 = owner flow (after the email is confirmed) · 3 = invited person (no code: the
                                                 invitation is matched by the signed-in email) · 4 = invited person, second look
  Output: tests/screenshots/recorrido/RECORRIDO_ROUTERO_<fase>.md
*/
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { staticServer } from "../helper_server.mts";
import { indexPath, INDEX_ROOT } from "../helper_page.mts";
import { WalkthroughRun, uiControls, OUTPUT } from "./_base.mts";

const URL_SB = process.env.ROUTERO_SUPABASE_URL!,
  KEY = process.env.ROUTERO_SUPABASE_KEY!;
if (!URL_SB || !KEY || !/^sb_publishable_/.test(KEY))
  throw new Error("set ROUTERO_SUPABASE_URL and a publishable ROUTERO_SUPABASE_KEY");
const PHASE = process.env.WT_FASE || "1";
const EMAIL = process.env.WT_EMAIL!,
  PASS = process.env.WT_PASS!,
  EMAIL2 = process.env.WT_EMAIL2 || "",
  PASS2 = process.env.WT_PASS2 || "";
indexPath();
const s = await staticServer(INDEX_ROOT);
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const nav = await chromium.launch(proxy ? { proxy: { server: proxy, bypass: "127.0.0.1,localhost" } } : {});
const ctx = await nav.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
await ctx.addInitScript(
  `if (window.ROUTERO === undefined) window.ROUTERO = { url: ${JSON.stringify(URL_SB)}, publishableKey: ${JSON.stringify(KEY)} };`
);
const pg = await ctx.newPage();
pg.setDefaultTimeout(8000);
const R = new WalkthroughRun(pg, "routero-" + PHASE);
const DEBUG = !!process.env.RECORRIDO_DEBUG;
const dump = async (t: string) => {
  if (DEBUG) console.log("--- " + t + "\n" + (await uiControls(pg)));
};
const text = async (sel = "main") => (await pg.innerText(sel)).replace(/\s+/g, " ").trim();
const click = async (sel: string) => {
  await pg.evaluate((q) => {
    const e = document.querySelector(q) as HTMLElement | null;
    if (!e) throw new Error("no element " + q);
    e.click();
  }, sel);
};
const go = async (route: string) => {
  if (pg.url().endsWith("#/" + route)) {
    await pg.evaluate(() => {
      location.hash = "#/inicio";
    });
    await pg.waitForTimeout(250);
  }
  await pg.evaluate((h) => {
    location.hash = h;
  }, "#/" + route);
  await pg.waitForTimeout(900);
};
const login = async () => (await pg.innerText("#login").catch(() => "")).replace(/\s+/g, " ").trim();
const message = async () =>
  await pg
    .$$eval("#login #lg-error, #login .error, #login [role=alert], #login .legal-error, #login .texto-error", (es) =>
      es
        .map((e) => (e.textContent || "").trim())
        .filter(Boolean)
        .join(" | ")
    )
    .catch(() => "");
const network: string[] = [];
pg.on("response", (r) => {
  const u = r.url();
  if (u.includes("supabase.co"))
    network.push(`${r.request().method()} ${r.status()} ${u.replace(URL_SB, "")}`.slice(0, 140));
});
const networkSince = (i: number) => network.slice(i);
const read = async (sql: string) => fs.appendFileSync(path.join(OUTPUT, "SQL_PENDIENTE.txt"), sql + "\n");

await R.paso("Open the app (Routero mode)", "Open the app with the test project configured", async () => {
  await pg.goto(s.url);
  await pg.waitForSelector("#lg-correo", { timeout: 15000 });
  await R.enganchar();
  await dump("login");
  return "Login screen: " + (await login()).slice(0, 240);
});

if (PHASE === "1") {
  await R.paso(
    "Sign in with an unknown account",
    "Type an email that does not exist and a password, press Sign in",
    async () => {
      await pg.fill("#lg-correo", "nobody-" + Date.now() + "@example.com");
      await pg.fill("#lg-clave", "wrongpass123");
      await click("#lg-entrar");
      await pg.waitForTimeout(2500);
      return "Message: " + (await message());
    }
  );
  await R.paso("Create account — tab", "Press the “Create account” tab", async () => {
    await click("#lg-crear");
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
      await click("#lg-crear-ok");
      await pg.waitForTimeout(500);
      const withoutLegal = await message();
      const boxes = pg.locator("#login input[type=checkbox]");
      const n = await boxes.count();
      for (let k = 0; k < n; k++) await boxes.nth(k).check();
      await click("#lg-crear-ok");
      await pg.waitForTimeout(500);
      return (
        "Without ticking Terms/Privacy: “" +
        withoutLegal +
        "” · with both ticked and a 5-letter password: “" +
        (await message()) +
        "”"
      );
    }
  );
  await R.paso("Create account — real", "Same form with a proper password; press Create", async () => {
    const i = network.length;
    await pg.fill("#lg-clave", PASS);
    await click("#lg-crear-ok");
    await pg.waitForTimeout(4000);
    await dump("tras crear");
    return "Screen: " + (await login()).slice(0, 300) + " · requests: " + JSON.stringify(networkSince(i));
  });
  await R.paso(
    "Sign in before confirming the email",
    "Go back, sign in with the new account before clicking the email link",
    async () => {
      await click("#lg-volver").catch(() => {});
      await pg.waitForTimeout(300);
      await pg.fill("#lg-correo", EMAIL);
      await pg.fill("#lg-clave", PASS);
      await click("#lg-entrar");
      await pg.waitForTimeout(3000);
      await dump("sin confirmar");
      return "Message: " + (await message()) + " · screen: " + (await login()).slice(0, 200);
    }
  );
}

if (PHASE === "2") {
  await R.paso("Sign in (email confirmed)", "Email + password, Sign in", async () => {
    const i = network.length;
    await pg.fill("#lg-correo", EMAIL);
    await pg.fill("#lg-clave", PASS);
    await click("#lg-entrar");
    await pg.waitForTimeout(5000);
    await dump("tras entrar");
    return (
      "Screen: " +
      ((await login()) || "(login overlay gone) " + (await text()).slice(0, 200)).slice(0, 320) +
      " · requests: " +
      JSON.stringify(networkSince(i).slice(0, 12))
    );
  });
  await R.paso("Legal acceptance", "If Terms/Privacy are asked, tick both and accept", async () => {
    const boxes = pg.locator("#capa-modales input[type=checkbox], #login input[type=checkbox]");
    const n = await boxes.count();
    for (let k = 0; k < n; k++)
      await boxes
        .nth(k)
        .check()
        .catch(() => {});
    await click("#lg-aceptar").catch(() => {});
    await pg.waitForTimeout(3000);
    await dump("tras legal");
    return (
      n + " checkboxes · screen: " + ((await login()) || "(in the app) " + (await text()).slice(0, 200)).slice(0, 300)
    );
  });
  await R.paso(
    "Company after sign-up in another tab",
    "The company name typed at sign-up lived in that tab; see what this new tab offers",
    async () => {
      await dump("empresa");
      return ((await login()) || "(in the app) " + (await text()).slice(0, 300)).slice(0, 400);
    }
  );
  await R.paso("Create the company if asked", "Type “Walkthrough Test” and confirm", async () => {
    const field = pg.locator("#lg-empresa");
    if (await field.count()) {
      await field.fill("Walkthrough Test");
      await click("#lg-crear-ok");
      await pg.waitForTimeout(5000);
    }
    await dump("tras empresa");
    return ((await login()) || "(in the app) " + (await text()).slice(0, 300)).slice(0, 400);
  });
  await R.paso(
    "First-run wizard (online)",
    "Beverage distributor → name → modules → Start empty → Finish",
    async () => {
      if (!(await pg.locator("#as-sig").count())) return "No wizard shown";
      await click("#as-tipo-bebidas");
      await click("#as-sig");
      await pg.waitForTimeout(300);
      if (await pg.locator("#as-nombre").count()) {
        const v = await pg.inputValue("#as-nombre");
        if (!v) await pg.fill("#as-nombre", "Walkthrough Test");
        await click("#as-sig");
        await pg.waitForTimeout(300);
      }
      await click("#as-sig");
      await pg.waitForTimeout(300);
      await click("#as-op-vacio").catch(() => {});
      await click("#as-sig");
      await pg.waitForTimeout(2500);
      return (
        "Title: " +
        (await pg.title()) +
        " · chip: " +
        (await text("#chip-sync, .chip-sync, [class*=chip]").catch(() => ""))
      );
    }
  );
  await R.paso(
    "Catalog — product with two packs (online)",
    "New product “Cola Sync”, Add a pack ×2, fill both, Save",
    async () => {
      const i = network.length;
      await go("catalogo/nuevo");
      await pg.fill("#pf-nombre", "Cola Sync");
      await click('[data-a="agregar-una"]');
      await click('[data-a="agregar-una"]');
      const f = (k: number, c: string, v: string) => pg.fill(`#pf-var [data-i="${k}"][data-k="${c}"]`, v);
      await f(0, "tamano", "12 oz");
      await f(0, "sabor", "Original");
      await f(0, "precio", "10");
      await f(1, "tamano", "12 oz");
      await f(1, "sabor", "Cherry");
      await f(1, "precio", "11");
      await click('[data-a="guardar"]');
      await pg.waitForTimeout(4000);
      return "Route: " + pg.url().replace(/^.*#/, "#") + " · requests: " + JSON.stringify(networkSince(i));
    }
  );
  await R.paso(
    "Catalog — product by combinations (online)",
    "New product “Agua Sync”, sizes 500 ml/1 L × flavors Natural/Lemon, Create combinations, prices, Save",
    async () => {
      const i = network.length;
      await go("catalogo/nuevo");
      await pg.fill("#pf-nombre", "Agua Sync");
      const size = pg.locator('main input[aria-label="Add size"]');
      const sat = pg.locator('main input[aria-label="Add flavor"]');
      for (const t of ["500 ml", "1 L"]) {
        await size.fill(t);
        await size.press("Enter");
      }
      for (const x of ["Natural", "Lemon"]) {
        await sat.fill(x);
        await sat.press("Enter");
      }
      await click('[data-a="combinar"]');
      await pg.waitForTimeout(200);
      const prices = pg.locator('#pf-var [data-k="precio"]');
      const n = await prices.count();
      for (let k = 0; k < n; k++) await prices.nth(k).fill(String(5 + k));
      await click('[data-a="guardar"]');
      await pg.waitForTimeout(4000);
      return n + " packs · route: " + pg.url().replace(/^.*#/, "#") + " · requests: " + JSON.stringify(networkSince(i));
    }
  );
  await R.paso("Reload — does the catalog come back from the server?", "Reload the tab and open Catalog", async () => {
    await pg.reload();
    await pg.waitForTimeout(6000);
    await dump("tras recargar");
    if (await pg.locator("#lg-correo").count())
      return "Asked to sign in again after reload: " + (await login()).slice(0, 200);
    await go("catalogo");
    return (
      (await text()).slice(0, 260) +
      " · products in memory: " +
      JSON.stringify(
        await pg.evaluate(() =>
          (window as any).LP.datos.productos().map((p: any) => p.nombre + ":" + p.variantes.length)
        )
      )
    );
  });
  await R.paso("Settings → Team", "Open Settings → Team", async () => {
    await go("config/equipo");
    await pg.waitForTimeout(1500);
    await dump("equipo");
    return (await text("#cfg-panel-host")).slice(0, 400);
  });
  await R.paso("Team — invite with an invalid email", "Type “notanemail” and press Invite", async () => {
    await pg.fill("#eq-correo", "notanemail");
    await click("#eq-invitar");
    await pg.waitForTimeout(500);
    return "Message: " + (await text("#eq-error").catch(() => ""));
  });
  await R.paso(
    "Team — invite the second person",
    "Type the second email, choose the Despacho profile, press Invite",
    async () => {
      const i = network.length;
      await pg.fill("#eq-correo", EMAIL2);
      const options = await pg.$$eval("#eq-perfil option", (os) =>
        os.map((o) => o.textContent + "=" + (o as HTMLOptionElement).value)
      );
      const after = options.find((o) => /despacho|dispatch/i.test(o));
      if (after) await pg.selectOption("#eq-perfil", after.split("=")[1]);
      await click("#eq-invitar");
      await pg.waitForTimeout(4000);
      await dump("tras invitar");
      return (
        "Profiles offered: " +
        JSON.stringify(options) +
        " · pending list: " +
        (await text("#eq-pendientes").catch(() => "")).slice(0, 300) +
        " · no code or link is shown · requests: " +
        JSON.stringify(networkSince(i)) +
        " · error box: " +
        (await text("#eq-error").catch(() => ""))
      );
    }
  );
  await R.paso("Team — list after inviting", "Look at the Team list (pending invitation with Cancel)", async () => {
    await pg.waitForTimeout(1500);
    return (await text("#cfg-panel-host")).slice(0, 500);
  });
  await R.paso("Sign out", "Settings → Account → Sign out (or the sidebar button)", async () => {
    await click("#lg-salir").catch(async () => {
      await go("config/cuenta");
      await click('[data-a="salir"], #btn-salir').catch(() => {});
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

if (PHASE === "3" || PHASE === "4") {
  // The invited person needs no code: after signing in with the invited email, the pending invitation shows as a card.
  await R.paso(
    "Invited person signs in and sees the invitation card",
    "Email 2 + password, Sign in; tick Terms/Privacy if asked",
    async () => {
      const i = network.length;
      await pg.fill("#lg-correo", EMAIL2);
      await pg.fill("#lg-clave", PASS2);
      await click("#lg-entrar");
      await pg.waitForTimeout(4000);
      const boxes = pg.locator("#capa-modales input[type=checkbox], #login input[type=checkbox]");
      const n = await boxes.count();
      for (let k = 0; k < n; k++)
        await boxes
          .nth(k)
          .check()
          .catch(() => {});
      await click("[data-legal-continuar]").catch(() => {});
      await pg.waitForTimeout(3000);
      await dump("entrar 2");
      return (
        "Cards: " +
        (await pg.locator(".lg-invitacion-tarjeta").allInnerTexts()).join(" | ") +
        " · requests: " +
        JSON.stringify(networkSince(i).slice(0, 10))
      );
    }
  );
  await R.paso("Invited person joins", "Press Join the company on the card", async () => {
    const i = network.length;
    await pg.locator(".lg-invitacion-tarjeta button.btn-primario").first().click();
    await pg.waitForTimeout(5000);
    await dump("tras unir");
    return (
      "Screen: " +
      ((await login()) || "(in the app) " + (await text()).slice(0, 240)).slice(0, 360) +
      " · title: " +
      (await pg.title()) +
      " · menu: " +
      JSON.stringify(
        await pg.evaluate(() => [...document.querySelectorAll("#nav-lateral .nav-item span")].map((e) => e.textContent))
      ) +
      " · requests: " +
      JSON.stringify(networkSince(i).slice(0, 12))
    );
  });
}

if (PHASE === "4") {
  await R.paso("Invited person — catalog is read-only?", "Open Catalog as Despacho", async () => {
    await go("catalogo");
    return (
      (await text()).slice(0, 300) +
      " · New product button present: " +
      ((await pg.locator('main a[href="#/catalogo/nuevo"]').count()) > 0)
    );
  });
}

if (PHASE === "5") {
  await R.paso("Sign in", "Owner signs in", async () => {
    await pg.fill("#lg-correo", EMAIL);
    await pg.fill("#lg-clave", PASS);
    await click("#lg-entrar");
    await pg.waitForTimeout(6000);
    return (await text()).slice(0, 120);
  });
  const NOMBRE5 = "Cliente Completo " + Date.now();
  const readCustomer = () =>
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
      const i = network.length;
      await go("clientes/nuevo");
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
      const before = await readCustomer();
      const sent = networkSince(i).filter((x) => /aplicar/.test(x));
      await pg.reload();
      await pg.waitForTimeout(7000);
      return (
        "Before reload: " +
        JSON.stringify(before) +
        " · sent: " +
        JSON.stringify(sent) +
        " · AFTER RELOAD: " +
        JSON.stringify(await readCustomer())
      );
    }
  );
  await R.paso(
    "Company settings: taxes and a sales rep, then reload",
    "Settings → Taxes: charge sales tax 6.625 %, Save; Settings → Sales reps: add Pedro; reload; read the config back",
    async () => {
      const i = network.length;
      await go("config/impuestos");
      await pg.check("#cx-iva");
      await pg.fill("#cx-ivap", "6.625");
      await click("#cfg-panel-host [data-g]");
      await pg.waitForTimeout(1500);
      await go("config/vendedores");
      await pg.fill("#cv-nuevo", "Pedro " + Date.now());
      await click("#cfg-panel-host [data-agregar]");
      await pg.waitForTimeout(2500);
      const readIt = () =>
        pg.evaluate(() => {
          const c = (window as any).LP.datos.config();
          return {
            ivaPct: c.impuestos && c.impuestos.ivaPct,
            ivaActivo: c.impuestos && c.impuestos.ivaActivo,
            vendedores: c.vendedores,
          };
        });
      const before = await readIt();
      const sent = networkSince(i).filter((x) => /aplicar/.test(x));
      await pg.reload();
      await pg.waitForTimeout(7000);
      return (
        "Before reload: " +
        JSON.stringify(before) +
        " · sent: " +
        JSON.stringify(sent) +
        " · AFTER RELOAD: " +
        JSON.stringify(await readIt())
      );
    }
  );
}

R.guardar(
  `RECORRIDO_ROUTERO_${PHASE}.md`,
  `# Routero — walkthrough against the test Supabase project (phase ${PHASE})\n\nGenerated by \`tests/walkthrough/walkthrough_routero.mts\`.`
);
fs.writeFileSync(path.join(OUTPUT, `RED_${PHASE}.txt`), network.join("\n"));
await nav.close();
await s.cerrar();
