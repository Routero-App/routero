/*
  tests/e2e_bases.mts — Company bases (where the trucks depart from and park), Playwright + Chrome.
  Usage: node tests/e2e_bases.mts [index|dist]
  Walk-through (one device, no login):
   1) Settings → Bases: validates (name and address required, coordinates in pairs), creates two bases (one for departure and parking,
      the other for parking only with typed coordinates) and marks the defaults; survives a reload.
   2) Settings → trucks: the truck offers its bases; the parking one is chosen for it and another truck keeps the defaults.
   3) Driver mode with stops, in list and by zone: "Depart from" card on top and "Park at" at the bottom, with address, notes and Maps link
      (by address or by the typed coordinates); the truck without stops shows nothing; without bases nothing extra appears.
   4) A driver without permission does not see the Bases section and nothing asks for the device location (geolocation is not used).
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright";
import { indexPath } from "./helper_page.mts";
import * as L from "./e2e_login.mts";
import { INIT as SEMILLA_REAL, photoPaths } from "./seed_la_popular.mts"; // the invented catalog as fixture (tests/test-data/)

declare const LP: any; // page global of the app

const ROOT = L.APP_ROOT;
const CAP = L.CAP;

async function run(name: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const errors: string[] = [];
  const step = (t: string): void => {
    n++;
    console.log("  " + String(n).padStart(2) + ". " + t);
  };
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      "window.LP_SIN_SPLASH = true; window.LP_SIN_SW = true; window.LP_SIN_LOGIN = true; window.LP_SIN_ASISTENTE = true; window.LP_SIN_GUIA = true;" +
      "window.__geo = 0; try { navigator.geolocation.getCurrentPosition = function(){ window.__geo++ }; navigator.geolocation.watchPosition = function(){ window.__geo++ }; } catch (e) {}"
  );
  await photoPaths(ctx);
  const pg = await ctx.newPage();
  pg.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(m.text());
  });
  pg.on("pageerror", (e) => errors.push(e.message));
  const go = (h: string): Promise<void> =>
    pg.evaluate((h) => {
      location.hash = h;
    }, h);
  await pg.goto(url);
  await pg.waitForSelector("body.listo");
  await pg.waitForSelector("#nav-lateral .nav-item");

  // without bases: the driver's route does not change
  await pg.evaluate(() => {
    var f = LP.util.hoy(),
      cam = LP.datos.config().camiones[0].id,
      zs = LP.datos.config().zonas,
      cl = LP.datos.clientes();
    var p = LP.datos.productos()[0],
      v = p.variantes[0];
    [
      [cl[0], zs[zs.length - 1]],
      [cl[1], zs[0]],
    ].forEach(function (x) {
      x[0].zona = x[1];
      LP.datos.registrarVenta(
        {
          tipo: "venta",
          clienteId: x[0].id,
          lineas: [
            {
              productoId: p.id,
              varianteId: v.id,
              descripcion: "Refresco de prueba",
              cajas: 2,
              precio: v.precio,
              unidades: v.unidades,
              oz: v.oz,
            },
          ],
          entrega: { fecha: f, camionId: cam },
        },
        null
      );
    });
  });
  await go("#/entregas/chofer");
  await pg.waitForSelector("[data-ruta-vista]");
  assert.equal(await pg.locator("[data-base-ruta]").count(), 0);
  step("Without bases the driver's route shows no extra cards");

  // 1) create bases
  await go("#/config/bases");
  await pg.waitForSelector("#sec-bases [data-bs-agregar]");
  assert.ok((await pg.locator("#sec-bases h3").innerText()).includes("Bases"));
  await pg.click("[data-bs-agregar]");
  await pg.waitForSelector("#bs-n0");
  await pg.click("[data-bs-guardar]");
  assert.notEqual(await pg.locator("[data-base='0'] [data-error]").innerText(), "", "an empty base is not saved");
  assert.equal(await pg.evaluate(() => LP.datos.config().bases.length), 0);
  await pg.fill("#bs-n0", "Main Warehouse");
  await pg.fill("#bs-d0", "100 Main St, Camden NJ");
  await pg.fill("#bs-t0", "Gate code 1234, opens 6am");
  await pg.check("#bs-te0");
  await pg.check("#bs-ds0");
  await pg.check("#bs-de0");
  await pg.fill("#bs-la0", "39.9");
  await pg.click("[data-bs-guardar]");
  assert.ok(
    (await pg.locator("[data-base='0'] [data-error]").innerText()).includes("go together"),
    await pg.locator("[data-base='0'] [data-error]").innerText()
  );
  await pg.fill("#bs-la0", "");
  await pg.click("[data-bs-guardar]");
  await pg.waitForTimeout(200);
  assert.equal(await pg.evaluate(() => LP.datos.config().bases.length), 1);
  await pg.click("[data-bs-agregar]");
  await pg.waitForSelector("#bs-n1");
  await pg.fill("#bs-n1", "Night Lot");
  await pg.fill("#bs-d1", "9 Lot Rd, Camden NJ");
  await pg.uncheck("#bs-ts1");
  await pg.check("#bs-te1");
  await pg.fill("#bs-la1", "39.925946");
  await pg.fill("#bs-lo1", "-75.11962");
  await pg.check("#bs-de1");
  assert.ok(!(await pg.locator("#bs-de0").isChecked()), "a single default parking base on screen");
  await pg.click("[data-bs-guardar]");
  await pg.waitForTimeout(200);
  const b = await pg.evaluate(() =>
    LP.datos.config().bases.map(function (x: any) {
      return [x.nombre, x.tipos.join("+"), x.defectoSalida, x.defectoEstacionamiento, x.lat];
    })
  );
  assert.deepEqual(b, [
    ["Main Warehouse", "salida+estacionamiento", true, false, null],
    ["Night Lot", "estacionamiento", false, true, 39.925946],
  ]);
  step("Settings → Bases: validates, saves two bases and leaves one default per type");
  await pg.screenshot({ path: path.join(CAP, `${name}-bases-config.png`) });
  await go("#/inicio");
  await go("#/config/bases");
  await pg.waitForSelector("#bs-n1");
  assert.ok(
    (await pg.inputValue("#bs-n1")) === "Night Lot" &&
      (await pg.isChecked("#bs-de1")) &&
      (await pg.inputValue("#bs-la1")) === "39.925946"
  );
  step("They survive a page reload");

  // 2) trucks
  await pg.evaluate(() => {
    var c = LP.datos.config();
    if (c.camiones.length < 2) {
      c.camiones.push({ id: LP.datos.nuevoId("CAM-"), nombre: "Camión 2", capacidad: 300 });
      LP.datos.guardarConfig(c);
    }
  });
  await go("#/config/camiones");
  await pg.waitForSelector('[data-bsal="0"]');
  assert.ok(
    (await pg.locator('[data-bsal="0"] option').first().innerText()).includes("Company default: Main Warehouse")
  );
  const opts = await pg.locator('[data-bpar="0"] option').allInnerTexts();
  assert.ok(opts.includes("Night Lot") && opts.includes("Main Warehouse"), JSON.stringify(opts));
  assert.ok(
    !(await pg.locator('[data-bsal="0"] option').allInnerTexts()).includes("Night Lot"),
    "Night Lot is not a departure base"
  );
  await pg.selectOption('[data-bpar="0"]', { label: "Main Warehouse" });
  await pg.click("#sec-camiones [data-g]");
  await pg.waitForTimeout(200);
  const cam0 = await pg.evaluate(() => {
    var c = LP.datos.config().camiones[0];
    return [c.baseSalidaId || "", c.baseEstacionamientoId];
  });
  assert.ok(
    cam0[0] === "" && cam0[1] === (await pg.evaluate(() => LP.datos.config().bases[0].id)),
    JSON.stringify(cam0)
  );
  step("Trucks: they choose their departure and parking base (empty = the company's default)");

  // 3) driver's route
  for (const mode of ["lista", "zona"]) {
    await go("#/config/personalizar");
    await pg.waitForSelector("#pz-guardar");
    await pg.click('[data-pz-tab="vistas"]');
    await pg.selectOption("#pz-ruta-modo", mode);
    await pg.click("#pz-guardar");
    await pg.waitForTimeout(300);
    await go("#/entregas/chofer");
    await pg.waitForSelector(`[data-ruta-vista="${mode}"]`);
    const tj = pg.locator("[data-base-ruta]");
    assert.equal(await tj.count(), 2, String(await tj.count()));
    const out = pg.locator('[data-base-ruta="salida"]');
    const par = pg.locator('[data-base-ruta="estacionamiento"]');
    const outTxt = await out.innerText();
    assert.ok(
      outTxt.includes("Depart from: Main Warehouse") &&
        outTxt.includes("100 Main St, Camden NJ") &&
        outTxt.includes("Gate code 1234")
    );
    assert.ok((await par.innerText()).includes("Park at: Main Warehouse"), await par.innerText());
    const hs = (await out.locator("a").getAttribute("href"))!;
    assert.ok(
      hs.startsWith("https://www.google.com/maps/search/?api=1&query=100%20Main") &&
        (await out.locator("a").getAttribute("target")) === "_blank",
      hs
    );
    assert.ok((await out.locator("a").innerText()).includes("Open in Maps"));
    const order: string[] = await pg.evaluate(() => {
      var r = document.querySelector("[data-ruta-vista]")!;
      var k = [...r.children].map(function (e) {
        return e.hasAttribute("data-base-ruta")
          ? e.getAttribute("data-base-ruta")!
          : e.hasAttribute("data-ruta-zona")
            ? "zona"
            : e.classList.contains("parada")
              ? "parada"
              : "otro";
      });
      return k;
    });
    assert.ok(
      order[0] === "salida" && order.at(-1) === "estacionamiento" && order.filter((x) => x === "parada").length === 2,
      JSON.stringify(order)
    );
    step(
      `Modo chofer (${mode}): 'Depart from' arriba y 'Park at' abajo con dirección, notas y enlace a Maps ${JSON.stringify(order).replaceAll('"', "'").replaceAll(",", ", ")}`
    );
    await pg.screenshot({ path: path.join(CAP, `${name}-bases-ruta-${mode}.png`) });
  }
  // parking chosen with coordinates: the link uses that point
  await pg.evaluate(() => {
    var c = LP.datos.config();
    c.camiones[0].baseEstacionamientoId = c.bases[1].id;
    LP.datos.guardarConfig(c);
  });
  await go("#/entregas");
  await go("#/entregas/chofer");
  await pg.waitForSelector('[data-base-ruta="estacionamiento"]');
  let par = pg.locator('[data-base-ruta="estacionamiento"]');
  assert.ok(
    (await par.innerText()).includes("Park at: Night Lot") &&
      (await par.locator("a").getAttribute("href"))!.includes("query=39.925946%2C-75.11962"),
    (await par.locator("a").getAttribute("href")) ?? ""
  );
  step("With coordinates typed by the company the link opens that point");

  // Delivery evidence: real canvas capture, offline save and reload.
  const stop = pg.locator(".parada[data-v]").first();
  const deliveryId = (await stop.getAttribute("data-v"))!;
  const saleSignature =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
  await pg.evaluate(
    (x) => {
      var v = LP.datos.venta(x.id);
      v.firma = x.firma;
      LP.datos.saveSale(v);
    },
    { id: deliveryId, firma: saleSignature }
  );
  await ctx.setOffline(true);
  await stop.locator('[data-a="entregado"]').click();
  await pg.fill("#me-quien", "Demo Receiver");
  await pg.click("#me-firma");
  await pg.waitForSelector("#fi-lienzo");
  const box = await pg.locator("#fi-lienzo").boundingBox();
  assert.ok(box && box.width > 50 && box.height > 30);
  await pg.mouse.move(box.x + 20, box.y + 20);
  await pg.mouse.down();
  await pg.mouse.move(box.x + 80, box.y + 40, { steps: 8 });
  await pg.mouse.up();
  await pg.click("#fi-ok");
  await pg.waitForSelector("#fi-lienzo", { state: "detached" });
  await pg.locator(".modal-capa").last().locator('[data-boton="1"]').click();
  await pg.waitForSelector("#me-quien", { state: "detached" });
  const evidence = await pg.evaluate((id) => {
    var v = LP.datos.venta(id);
    return { firma: v.entrega.firma, receptor: v.entrega.recibidoPor, venta: v.firma, estado: v.entrega.estado };
  }, deliveryId);
  assert.ok(evidence.firma.startsWith("data:image/png;base64,") && evidence.receptor === "Demo Receiver");
  assert.ok(evidence.venta === saleSignature && evidence.estado === "entregado");
  await go("#/inicio");
  await go("#/entregas/chofer");
  await pg.waitForSelector("[data-ruta-vista]");
  assert.equal(await pg.evaluate((id) => LP.datos.venta(id).entrega.firma, deliveryId), evidence.firma);
  await pg.locator(`[data-v="${deliveryId}"] [data-a="ver-firma"]`).click();
  await pg.waitForSelector(".modal-capa img");
  assert.equal(await pg.locator(".modal-capa img").getAttribute("src"), evidence.firma);
  assert.ok((await pg.locator(".modal-capa").last().innerText()).includes("Demo Receiver"));
  await pg.locator(".modal-capa").last().locator('[data-boton="0"]').click();

  const onReceipt = await pg.evaluate(async (id) => {
    const size = async (src: string) => {
      const im = new Image();
      im.src = src;
      await im.decode();
      return [im.naturalWidth, im.naturalHeight];
    };
    const v = LP.datos.venta(id),
      atSale = v.firma,
      atDelivery = v.entrega.firma;
    v.firma = null;
    const images = (doc: any) =>
      doc.lineas.filter((l: any) => l.tipo === "imagen" && !l.etiqueta).map((l: any) => l.src);
    const prepared = LP.impresion.preparar({ tipo: "venta", id });
    const result: any = { images: images(prepared), size: await size(atDelivery) };
    // passes the format check and cannot be drawn
    v.entrega.firma = "data:image/png;base64,iVBORw0KGgoAAAAA";
    const damaged = LP.impresion.preparar({ tipo: "venta", id });
    result.damaged = images(damaged).length;
    result.shared = (await LP.recibo.aLienzo(damaged.lineas, { puntos: 384, cols: 32 })).width;
    const print = window.print;
    result.printed = 0;
    window.print = () => {
      result.printed++;
    };
    result.ok = (await LP.systemPrinting.imprimir(damaged.lineas, damaged.cfg, "58")).ok;
    window.print = print;
    LP.systemPrinting.quitar();
    v.firma = atSale;
    v.entrega.firma = atDelivery;
    return result;
  }, deliveryId);
  assert.deepEqual(onReceipt.images, [evidence.firma], "the delivery signature is on the receipt");
  assert.deepEqual(onReceipt.size, [160, 80], "a small signature is saved trimmed, without the empty canvas");
  assert.deepEqual(
    [onReceipt.damaged, onReceipt.shared, onReceipt.ok, onReceipt.printed],
    [1, 384, true, 1],
    "a damaged signature stops neither sharing nor printing"
  );
  step("The delivery signature is on the receipt, trimmed; a damaged one stops neither sharing nor printing");
  await ctx.setOffline(false);
  step(
    "Delivery signature and receiver survive offline and a reload; viewer available without altering the sale signature"
  );

  // truck without stops
  await pg.selectOption("#en-camion-chofer", { index: 1 });
  await pg.waitForTimeout(200);
  assert.equal(await pg.locator("[data-base-ruta]").count(), 0, "a truck without stops has no route");
  step("A truck without stops shows no cards");

  // 4) permissions and GPS
  await pg.evaluate(() => {
    LP.permisos.poner({ rol: "chofer", empresaId: "e", usuarioId: "u", nombre: "Chofer" });
  });
  assert.equal(await pg.evaluate(() => LP.permisos.puede("config:bases")), false);
  assert.equal(await pg.evaluate(() => LP.permisos.puedeRuta({ nombre: "config", args: ["bases"] })), false);
  await pg.evaluate(() => {
    LP.permisos.poner({ rol: "despacho", empresaId: "e", usuarioId: "u", nombre: "D" });
  });
  assert.equal(await pg.evaluate(() => LP.permisos.puede("config:bases")), true);
  assert.equal(await pg.evaluate(() => (window as any).__geo), 0, "nothing asked for the device's location");
  step("Only config:empresa / camiones:editar see Bases; nothing asked for the device's GPS");
  const bad = errors.filter((e) => !e.includes("favicon"));
  assert.ok(!bad.length, JSON.stringify(bad));
  await ctx.close();
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: indexPath(), dist: path.join(ROOT, "dist", "index.html") };
  let failures = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of which) {
      console.log(`\n== bases: ${routes[c]} ==`);
      try {
        await run(c, "file://" + routes[c], nav);
        console.log("  OK");
      } catch (e) {
        failures++;
        console.log(`  FAIL: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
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
