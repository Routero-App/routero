/*
  pruebas/e2e_bases.mts — Company bases (where the trucks depart from and park), Playwright + Chrome.
  Usage: node pruebas/e2e_bases.mts [index|dist]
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
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the invented catalog as fixture (pruebas/datos-prueba/)

declare const LP: any; // page global of the app

const ROOT = L.RAIZ;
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
  await rutasFotos(ctx);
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
  step("Sin bases la ruta del chofer no muestra tarjetas extra");

  // 1) create bases
  await go("#/config/bases");
  await pg.waitForSelector("#sec-bases [data-bs-agregar]");
  assert.ok((await pg.locator("#sec-bases h3").innerText()).includes("Bases"));
  await pg.click("[data-bs-agregar]");
  await pg.waitForSelector("#bs-n0");
  await pg.click("[data-bs-guardar]");
  assert.notEqual(await pg.locator("[data-base='0'] [data-error]").innerText(), "", "una base vacía no se guarda");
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
  assert.ok(!(await pg.locator("#bs-de0").isChecked()), "una sola predeterminada de estacionamiento en pantalla");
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
  step("Configuración → Bases: valida, guarda dos bases y deja una predeterminada por tipo");
  await pg.screenshot({ path: path.join(CAP, `${name}-bases-config.png`) });
  await go("#/inicio");
  await go("#/config/bases");
  await pg.waitForSelector("#bs-n1");
  assert.ok(
    (await pg.inputValue("#bs-n1")) === "Night Lot" &&
      (await pg.isChecked("#bs-de1")) &&
      (await pg.inputValue("#bs-la1")) === "39.925946"
  );
  step("Sobreviven a recargar la página");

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
    "Night Lot no es base de salida"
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
  step("Camiones: eligen su base de salida y de estacionamiento (vacío = la predeterminada de la empresa)");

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
  step("Con coordenadas escritas por la empresa el enlace abre ese punto");

  // Delivery evidence: real canvas capture, offline save and reload.
  const stop = pg.locator(".parada[data-v]").first();
  const deliveryId = (await stop.getAttribute("data-v"))!;
  const saleSignature =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
  await pg.evaluate(
    (x) => {
      var v = LP.datos.venta(x.id);
      v.firma = x.firma;
      LP.datos.guardarVenta(v);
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
  await ctx.setOffline(false);
  step("Firma y receptor de entrega sobreviven offline y a recarga; visor disponible sin alterar firma de venta");

  // truck without stops
  await pg.selectOption("#en-camion-chofer", { index: 1 });
  await pg.waitForTimeout(200);
  assert.equal(await pg.locator("[data-base-ruta]").count(), 0, "un camión sin paradas no tiene ruta");
  step("Un camión sin paradas no muestra tarjetas");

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
  assert.equal(await pg.evaluate(() => (window as any).__geo), 0, "nada pidió la ubicación del aparato");
  step("Solo config:empresa / camiones:editar ven Bases; nada pidió el GPS del aparato");
  const bad = errors.filter((e) => !e.includes("favicon"));
  assert.ok(!bad.length, JSON.stringify(bad));
  await ctx.close();
}

async function main(): Promise<void> {
  const which = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const routes: Record<string, string> = { index: rutaIndex(), dist: path.join(ROOT, "dist", "index.html") };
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
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!failures ? "TODO EN VERDE" : `${failures} con fallas`));
  process.exit(failures ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
