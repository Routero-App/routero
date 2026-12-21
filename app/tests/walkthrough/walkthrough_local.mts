/*
  tests/walkthrough/walkthrough_local.mts — Step-by-step walkthrough of the whole app in local mode (no sign-in, nothing saved).
  Every step is recorded (action, route, what the screen shows, toasts/warnings/modals shown to the person, console errors,
  screenshot) and written to tests/screenshots/recorrido/RECORRIDO_LOCAL.md. Usage: node tests/walkthrough/walkthrough_local.mts
  Set RECORRIDO_DEBUG=1 to print the controls of each screen while writing new steps.
*/
import { openLocal, uiControls, WalkthroughRun } from "./_base.mts";

const { pg, url, cerrar: close } = await openLocal();
const R = new WalkthroughRun(pg, "local");
const DEBUG = !!process.env.RECORRIDO_DEBUG;
const dump = async (t: string) => {
  if (DEBUG) console.log("--- " + t + "\n" + (await uiControls(pg)));
};
const go = async (route: string) => {
  // the router only re-renders on hashchange: when we are already on that route, pass through Home first
  if (pg.url().endsWith("#/" + route)) {
    await pg.evaluate(() => {
      location.hash = "#/inicio";
    });
    await pg.waitForTimeout(250);
  }
  await pg.evaluate((h) => {
    location.hash = h;
  }, "#/" + route);
  await pg.waitForTimeout(700);
};
const text = async (sel = "main") => (await pg.innerText(sel)).replace(/\s+/g, " ").trim();

/* ---------- 0. Opening ---------- */
await R.paso("Open the app", "Open the app's address in the browser", async () => {
  await pg.goto(url);
  await pg.waitForTimeout(1500);
  await R.enganchar();
  const chip = await text("#estado-sync, .chip-estado, [class*=chip]").catch(() => "");
  return "Status chip: " + chip.slice(0, 80) + ". The first-run wizard opens on top of Home.";
});

/* ---------- 1. First-run wizard ---------- */
await R.paso("Wizard step 1 — business type", "Choose “Beverage distributor”, press Next", async () => {
  await pg.click("#as-tipo-bebidas");
  await pg.click("#as-sig");
});
await R.paso("Wizard step 2 — company and brand", "Type the company name, phone, city, state; press Next", async () => {
  await pg.fill("#as-nombre", "Walkthrough Beverages");
  await pg.fill("#as-tel", "201-555-0100");
  await pg.fill("#as-ciudad", "Newark");
  await pg.fill("#as-estado", "NJ");
  await pg.click("#as-sig");
});
await R.paso("Wizard step 2 — validation", "Go back, clear the company name and press Next", async () => {
  await pg.click("#as-atras");
  await pg.fill("#as-nombre", "");
  await pg.click("#as-sig");
  await pg.waitForTimeout(300);
  const err = await text("#capa-modales .error, #capa-modales .campo-error, #capa-modales [aria-invalid=true]").catch(
    () => ""
  );
  const next = await pg.$("#as-nombre");
  await pg.fill("#as-nombre", "Walkthrough Beverages");
  await pg.click("#as-sig");
  return next
    ? "Stays on step 2 with an empty name" + (err ? ` (error text: “${err}”)` : " (no inline error text found)")
    : "Advanced with an empty name (!)";
});
await R.paso(
  "Wizard step 3 — modules",
  "Leave the template's suggested modules, turn Inventory and Deliveries on, press Next",
  async () => {
    for (const m of ["inventario", "entregas", "cobros"]) {
      const c = pg.locator(`[data-modulo="${m}"]`);
      if (!(await c.isChecked())) await c.check();
    }
    await pg.click("#as-sig");
  }
);
await R.paso("Wizard step 4 — products", "Choose “Start empty”, press Finish", async () => {
  await pg.click("#as-op-vacio");
  await pg.click("#as-sig");
  await pg.waitForTimeout(800);
  return "Title now: " + (await pg.title());
});

/* ---------- 2. Home ---------- */
await R.paso("Home (empty company)", "Look at the Home dashboard right after setup", async () => {
  await go("inicio");
  return (await text()).slice(0, 220);
});

/* ---------- 3. Catalog ---------- */
await R.paso("Catalog — empty list", "Open Catalog", async () => {
  await go("catalogo");
  await dump("catalogo");
  return (await text()).slice(0, 160);
});
await R.paso(
  "New product — save with nothing filled",
  "Open New product and press Save product without filling anything",
  async () => {
    await go("catalogo/nuevo");
    await pg.click('[data-a="guardar"]');
  }
);
await R.paso("New product — name only, no packs", "Type a name and press Save", async () => {
  await pg.fill("#pf-nombre", "Cola Classic");
  await pg.click('[data-a="guardar"]');
  await pg.waitForTimeout(300);
  await pg.click("#capa-modales button.btn-primario, #capa-modales button").catch(() => {});
});
await R.paso(
  "New product — two packs added one by one",
  "Press “Add a pack” twice, fill size/flavor/price in both, Save",
  async () => {
    await pg.click('[data-a="agregar-una"]');
    await pg.click('[data-a="agregar-una"]');
    await dump("packs");
    const f = (i: number, k: string, v: string) => pg.fill(`#pf-var [data-i="${i}"][data-k="${k}"]`, v);
    await f(0, "tamano", "12 oz");
    await f(0, "sabor", "Original");
    await f(0, "precio", "10.00");
    await f(1, "tamano", "12 oz");
    await f(1, "sabor", "Cherry");
    await f(1, "precio", "11.00");
    await pg.click('[data-a="guardar"]');
    await pg.waitForTimeout(500);
    const p = await pg.evaluate(() =>
      (window as any).LP.datos
        .productos()
        .map((p: any) => p.nombre + ": " + p.variantes.map((v: any) => `${v.tamano}/${v.sabor}/${v.precio}`).join(", "))
    );
    return "Saved products: " + JSON.stringify(p);
  }
);
await R.paso(
  "New product — packs by combinations",
  "New product “Agua”, type sizes “500 ml, 1 L” and flavors “Natural, Lemon” as chips, press “Create combinations”, Save",
  async () => {
    await go("catalogo/nuevo");
    await pg.fill("#pf-nombre", "Agua");
    await dump("chips");
    const size = pg.locator('main input[aria-label="Add size"]');
    const sat = pg.locator('main input[aria-label="Add flavor"]');
    await size.waitFor({ state: "visible" });
    for (const t of ["500 ml", "1 L"]) {
      await size.fill(t);
      await size.press("Enter");
    }
    for (const s of ["Natural", "Lemon"]) {
      await sat.fill(s);
      await sat.press("Enter");
    }
    await pg.click('[data-a="combinar"]');
    await pg.waitForTimeout(200);
    const n = await pg.locator('#pf-var [data-k="precio"]').count();
    const prices = pg.locator('#pf-var [data-k="precio"]');
    for (let i = 0; i < n; i++) await prices.nth(i).fill(String(5 + i));
    await pg.click('[data-a="guardar"]');
    await pg.waitForTimeout(500);
    return (
      `${n} packs created by combination; ` +
      JSON.stringify(
        await pg.evaluate(() =>
          (window as any).LP.datos.productos().map((p: any) => p.nombre + ": " + p.variantes.length + " packs")
        )
      )
    );
  }
);
await R.paso(
  "New product — duplicate pack",
  "New product “Dup”, add two packs with the same size and flavor, Save",
  async () => {
    await go("catalogo/nuevo");
    await pg.fill("#pf-nombre", "Dup");
    await pg.click('[data-a="agregar-una"]');
    await pg.click('[data-a="agregar-una"]');
    const f = (i: number, k: string, v: string) => pg.fill(`#pf-var [data-i="${i}"][data-k="${k}"]`, v);
    await f(0, "tamano", "1 L");
    await f(0, "sabor", "A");
    await f(0, "precio", "1");
    await f(1, "tamano", "1 L");
    await f(1, "sabor", "A");
    await f(1, "precio", "2");
    await pg.click('[data-a="guardar"]');
    await pg.waitForTimeout(400);
    await pg.click("#capa-modales button").catch(() => {});
  }
);
await R.paso(
  "New product — two packs with no price",
  "New product “Sin precio”, add two packs with size only (no price), Save",
  async () => {
    await go("catalogo/nuevo");
    await pg.fill("#pf-nombre", "Sin precio");
    await pg.click('[data-a="agregar-una"]');
    await pg.click('[data-a="agregar-una"]');
    const f = (i: number, k: string, v: string) => pg.fill(`#pf-var [data-i="${i}"][data-k="${k}"]`, v);
    await f(0, "tamano", "S");
    await f(1, "tamano", "M");
    await pg.click('[data-a="guardar"]');
    await pg.waitForTimeout(400);
    return "Route after save: " + pg.url().replace(/^.*#/, "#");
  }
);
await R.paso("Catalog — list with products", "Back to Catalog, search “cola”", async () => {
  await go("catalogo");
  await pg.fill("#k-q", "cola");
  await pg.waitForTimeout(300);
  return (await text()).slice(0, 200);
});
await R.paso("Catalog — edit a product", "Open Cola Classic, change the Cherry price to 12, Save", async () => {
  const id = await pg.evaluate(
    () => (window as any).LP.datos.productos().find((p: any) => p.nombre === "Cola Classic").id
  );
  await go("catalogo/" + id);
  await dump("editar producto");
  await pg.fill('#pf-var [data-i="1"][data-k="precio"]', "12");
  await pg.click('[data-a="guardar"]');
  await pg.waitForTimeout(400);
  return JSON.stringify(
    await pg.evaluate(() =>
      (window as any).LP.datos
        .productos()
        .find((p: any) => p.nombre === "Cola Classic")
        .variantes.map((v: any) => v.sabor + "=" + v.precio)
    )
  );
});

/* ---------- 4. Customers ---------- */
await R.paso("Customers — empty list", "Open Customers", async () => {
  await go("clientes");
  return (await text()).slice(0, 160);
});
await R.paso("New customer — save empty", "Open New customer, press Save customer with nothing filled", async () => {
  await go("clientes/nuevo");
  await pg.click("#cf-guardar");
});
await R.paso(
  "New customer — full form",
  "Fill name, type, contact, phone, address, zone, payment terms; Save",
  async () => {
    await pg.fill("#cf-nombre", "Pizzeria Walkthrough");
    await pg.selectOption("#cf-tipo", { index: 1 });
    await pg.fill("#cf-contacto", "Ana");
    await pg.fill("#cf-telefono", "973-555-0101");
    await pg.fill("#cf-direccion", "10 Market St");
    await pg.fill("#cf-ciudad", "Newark");
    await pg.fill("#cf-estado", "NJ");
    await pg.fill("#cf-cp", "07102");
    await pg.selectOption("#cf-formaPago", { index: 2 });
    await pg.click("#cf-guardar");
    await pg.waitForTimeout(500);
    return "Route: " + pg.url().replace(/^.*#/, "#");
  }
);
await R.paso("New customer — second one (cash only)", "Create “Bodega Centro”, cash only", async () => {
  await go("clientes/nuevo");
  await pg.fill("#cf-nombre", "Bodega Centro");
  await pg.selectOption("#cf-tipo", { index: 1 });
  await pg.selectOption("#cf-formaPago", { index: 1 });
  await pg.click("#cf-guardar");
  await pg.waitForTimeout(400);
  const withoutPhone = await text(".campo-error").catch(() => "");
  await pg.fill("#cf-telefono", "973-555-0202");
  await pg.click("#cf-guardar");
  await pg.waitForTimeout(400);
  return (
    "First save (no phone/address) → inline error “" +
    withoutPhone +
    "”; saved after adding a phone. Route: " +
    pg.url().replace(/^.*#/, "#")
  );
});
await R.paso("Customer detail", "Open the customer Pizzeria Walkthrough from the list", async () => {
  await go("clientes");
  await pg.click('main a:has-text("Pizzeria Walkthrough"), main [data-id]:has-text("Pizzeria Walkthrough")');
  await pg.waitForTimeout(500);
  await dump("cliente");
  return (await text()).slice(0, 220);
});

/* ---------- 5. Point of sale ---------- */
await R.paso("POS — open", "Open Point of Sale", async () => {
  await go("pos");
  await dump("pos");
  return (await text()).slice(0, 200);
});
await R.paso("POS — new sale", "Press New sale", async () => {
  await go("pos/nueva");
  await dump("pos/nueva");
  return (await text()).slice(0, 300);
});
const click = async (sel: string) => {
  await pg.evaluate((q) => {
    const e = document.querySelector(q) as HTMLElement | null;
    if (!e) throw new Error("no element " + q);
    e.click();
  }, sel);
};
const closeModal = async () => {
  await pg.evaluate(() => {
    const b = document.querySelector("#capa-modales button") as HTMLElement | null;
    if (b) b.click();
  });
  await pg.waitForTimeout(200);
};

await R.paso(
  "POS — pick the customer",
  "Press the customer button (General public → Change) and choose Pizzeria Walkthrough",
  async () => {
    await click("#pos-btn-cliente");
    await pg.waitForTimeout(400);
    const listBefore = await pg.$$eval("#capa-modales [data-id]", (es) => es.map((e) => e.getAttribute("data-id")));
    await pg.fill("#bc-q", "Pizzeria");
    await pg.waitForTimeout(300);
    await pg.click('#capa-modales [data-id]:has-text("Pizzeria Walkthrough")');
    await pg.waitForTimeout(300);
    return (
      "Picker listed before typing: " +
      JSON.stringify(listBefore) +
      " · customer button now: " +
      (await text("#pos-btn-cliente"))
    );
  }
);
const tapProduct = (txt: string) =>
  pg.evaluate((t) => {
    const b = [...document.querySelectorAll("main button[data-v]")].find((x) => (x.textContent || "").includes(t)) as
      HTMLElement | undefined;
    if (!b) throw new Error("no product button " + t);
    b.click();
  }, txt);
const addPack = async (txt: string, boxes: number) => {
  await tapProduct(txt);
  await pg.waitForTimeout(300);
  await pg.fill("#sv-cajas", String(boxes));
  await click("#sv-agregar");
  await pg.waitForTimeout(300);
};
await R.paso("POS — tap a product", "Tap Cola Original in the product list", async () => {
  await tapProduct("Original");
  await pg.waitForTimeout(300);
  await dump("selector pack");
  return "A pack selector opens: " + (await text("#capa-modales")).slice(0, 200);
});
await R.paso("POS — add 2 cases of Original", "In the selector type 2 cases, press Add to ticket", async () => {
  await pg.fill("#sv-cajas", "2");
  await click("#sv-agregar");
  await pg.waitForTimeout(400);
  return "Save button: " + (await text("#pos-cobrar"));
});
await R.paso("POS — add 1 case of Cherry", "Tap Cherry, 1 case, Add to ticket", async () => {
  await addPack("Cherry", 1);
  return "Save button: " + (await text("#pos-cobrar"));
});
await R.paso("POS — view ticket", "Open “View ticket”, look at the lines", async () => {
  await click('[data-a="ver-carrito"]');
  await pg.waitForTimeout(300);
  await dump("ticket");
  return (await text("main")).slice(0, 320);
});
await R.paso("POS — save on credit", "Payment: Credit; press the big save button", async () => {
  await click('main button[data-m="Crédito"]').catch(() => {});
  await click("#pos-cobrar");
  await pg.waitForTimeout(900);
  await dump("tras cobrar");
  return (
    "Route: " +
    pg.url().replace(/^.*#/, "#") +
    " · " +
    (await text("#capa-modales").catch(() => "")).slice(0, 200) +
    " · sales now: " +
    (await pg.evaluate(() => (window as any).LP.datos.ventas().length))
  );
});
await R.paso("POS — cash sale with change", "New sale for Bodega Centro, 1 Cherry, Cash, received $20", async () => {
  await closeModal();
  await go("pos/nueva");
  await click("#pos-btn-cliente");
  await pg.waitForTimeout(300);
  await pg.fill("#bc-q", "Bodega");
  await pg.waitForTimeout(300);
  await pg.evaluate(() => {
    const b = [...document.querySelectorAll("#capa-modales [data-id]")].find((x) =>
      (x.textContent || "").includes("Bodega Centro")
    ) as HTMLElement;
    b.click();
  });
  await pg.waitForTimeout(300);
  await addPack("Cherry", 1);
  const visibleBefore = await pg.locator("#pos-recibido").isVisible();
  if (!visibleBefore) await click("#pos-pago-toggle");
  await click('main button[data-m="Efectivo"]');
  await pg.waitForTimeout(200);
  if (!(await pg.locator("#pos-recibido").isVisible())) await click("#pos-pago-toggle");
  await pg.fill("#pos-recibido", "20");
  await pg.waitForTimeout(200);
  const before = await text("#pos-cobrar");
  await click("#pos-cobrar");
  await pg.waitForTimeout(900);
  return (
    "Button said “" +
    before +
    "” · after: " +
    (await text("#capa-modales").catch(() => "")).slice(0, 200) +
    " · sales now: " +
    (await pg.evaluate(() => (window as any).LP.datos.ventas().length))
  );
});
await R.paso("POS — empty sale", "New sale, press Clear, then save with no products", async () => {
  await closeModal();
  await go("pos/nueva");
  await click('main [data-a="vaciar"]').catch(() => {});
  await pg.waitForTimeout(200);
  await closeModal();
  await click("#pos-cobrar");
  await pg.waitForTimeout(400);
});

/* ---------- 6. Sales ---------- */
await R.paso("Sales list", "Open Sales", async () => {
  await closeModal();
  await go("ventas");
  await dump("ventas");
  return (await text()).slice(0, 260);
});
await R.paso("Sale detail", "Open ticket #1001", async () => {
  await pg.evaluate(() => {
    const f = [...document.querySelectorAll("main [data-id]")].find((x) => (x.textContent || "").includes("1001")) as
      HTMLElement | undefined;
    if (!f) throw new Error("ticket 1001 not in the list");
    f.click();
  });
  await pg.waitForTimeout(500);
  await dump("venta detalle");
  return (await text()).slice(0, 300);
});
/* ---------- 7. Payments ---------- */
await R.paso("Payments & Collections", "Open Payments (ticket #1001 is on credit: $32 pending)", async () => {
  await closeModal();
  await go("pagos");
  await dump("pagos");
  return (await text()).slice(0, 300);
});
await R.paso("Record a payment — open form", "Press Record payment", async () => {
  await click('main [data-a="registrar"]');
  await pg.waitForTimeout(400);
  await dump("registrar pago");
  return (await text("#capa-modales")).slice(0, 300);
});
await R.paso(
  "Record a payment — $12 cash from Pizzeria",
  "Choose Pizzeria Walkthrough, amount 12, Cash, save",
  async () => {
    await pg.evaluate(() => {
      const b = [...document.querySelectorAll("#capa-modales [data-id], #capa-modales button")].find((x) =>
        (x.textContent || "").includes("Pizzeria Walkthrough")
      ) as HTMLElement;
      b.click();
    });
    await pg.waitForTimeout(400);
    await dump("pago formulario");
    const amount = pg
      .locator("#capa-modales input[inputmode=decimal], #capa-modales input[placeholder='0.00']")
      .first();
    await amount.fill("12");
    const save = pg.locator("#capa-modales button.btn-primario, #capa-modales [data-boton='1']").first();
    await save.evaluate((b) => (b as HTMLElement).click());
    await pg.waitForTimeout(600);
    return "Payments screen now: " + (await text()).slice(0, 220);
  }
);
await R.paso("Sale — void", "Back on ticket #1001 press Void, type a reason, confirm", async () => {
  await closeModal();
  await go("ventas");
  await pg.evaluate(() => {
    const f = [...document.querySelectorAll("main [data-id]")].find((x) =>
      (x.textContent || "").includes("1001")
    ) as HTMLElement;
    f.click();
  });
  await pg.waitForTimeout(500);
  await click('main [data-a="anular"]');
  await pg.waitForTimeout(300);
  const dialog = await text("#capa-modales");
  await pg.fill("#anular-motivo", "Walkthrough test");
  await pg.evaluate(() => {
    const b = document.querySelector('#capa-modales [data-boton="1"]') as HTMLElement;
    b.click();
  });
  await pg.waitForTimeout(500);
  return "Dialog said: “" + dialog.slice(0, 220) + "” · now: " + (await text()).slice(0, 160);
});
/* ---------- 8. Inventory ---------- */
await R.paso("Inventory", "Open Inventory", async () => {
  await closeModal();
  await go("inventario");
  await dump("inventario");
  return (await text()).slice(0, 300);
});
await R.paso("Inventory — receive goods", "Press Receive goods, 10 cases of Cola Original, save", async () => {
  await click('main [data-a="recibir"]');
  await pg.waitForTimeout(400);
  await dump("recibir");
  return (await text("#capa-modales").catch(() => "no modal")).slice(0, 300);
});

/* ---------- 9. Deliveries ---------- */
await R.paso("Deliveries", "Open Deliveries", async () => {
  await closeModal();
  await go("entregas");
  await dump("entregas");
  return (await text()).slice(0, 300);
});
await R.paso(
  "Deliveries — next delivery day",
  "Press “Next delivery” (the sale was scheduled for tomorrow)",
  async () => {
    await pg.evaluate(() => {
      const b = [...document.querySelectorAll("main button")].find((x) =>
        /next delivery/i.test(x.textContent || "")
      ) as HTMLElement;
      b && b.click();
    });
    await pg.waitForTimeout(500);
    await dump("entregas manana");
    return (await text()).slice(0, 300);
  }
);

/* ---------- 10. Reports ---------- */
await R.paso("Reports", "Open Reports", async () => {
  await go("reportes");
  await dump("reportes");
  return (await text()).slice(0, 260);
});

/* ---------- 11. Settings ---------- */
for (const sec of [
  "empresa",
  "personalizar",
  "campos",
  "accesibilidad",
  "impresora",
  "numeracion",
  "impuestos",
  "inventario",
  "vendedores",
  "zonas",
  "camiones",
  "bases",
  "precio",
  "equipo",
  "respaldo",
  "demo",
  "borrar",
  "idioma",
  "web",
  "acerca",
  "plan",
  "cuenta",
]) {
  await R.paso("Settings — " + sec, "Open Settings → " + sec, async () => {
    await closeModal();
    await go("config/" + sec);
    await dump("config " + sec);
    return (await text("#cfg-panel-host")).slice(0, 260);
  });
}

R.guardar(
  "RECORRIDO_LOCAL.md",
  "# Routero — step-by-step walkthrough (local mode, no sign-in)\n\nGenerated by `tests/walkthrough/walkthrough_local.mts`. Each step: what was done, what the screen showed, what feedback the person got."
);
await close();
