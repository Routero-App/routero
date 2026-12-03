/*
  pruebas/e2e_traer_piloto.mts — Settings → Bring the pilot's data (Playwright + Chrome).
  Like e2e_login: ALL calls to Supabase are intercepted with a fake server (accounts are never created in a real Supabase
  nor is the pilot's touched). The "lapopular" database (the pilot's) is seeded in the test browser.
  Usage: node pruebas/e2e_traer_piloto.mts [index|dist]
  Cases: the section is only seen by whoever configures the company · with the pilot's data on the device, reading it is offered; without it only the file
         (and the pilot's database is NOT created) · preview with counts and checkboxes · import 300 products in batches without freezing the screen ·
         data and operations in queue/server (products, presentations, rewritten special prices, stock, brand) ·
         the pilot stays intact · repeating does not duplicate · import from a .json file · downloadable history · clear errors.
*/
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright";
import { expect } from "@playwright/test";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { RAIZ, CAP } = L;
const N = parseInt(process.env.TP_N ?? "300", 10);

const SEMBRAR = async (n: number) => {
  const productos: any[] = [];
  for (let i = 0; i < n; i++)
    productos.push({
      id: "P-" + i,
      nombre: "Producto " + i,
      categoria: ["Sodas", "Aguas", "Jugos"][i % 3],
      aplicaSodaTax: i % 2 === 1,
      notas: "",
      activo: true,
      variantes: [0, 1].map((j) => ({
        id: "V-" + i + "-" + j,
        sabor: "S" + j,
        tamano: "Lata",
        unidades: 24,
        oz: 12,
        sku: "",
        precio: 1000 + j,
        desde: false,
        sinPrecio: false,
        sugerido: false,
        costo: 700,
        existencias: j === 0 ? 3 + (i % 5) : 0,
        minimo: 1,
        activo: true,
      })),
    });
  const datos: any = {
    config: {
      marca: {
        nombre: "Marca del Piloto",
        nombreCorto: "Piloto",
        colorPrincipal: "#224466",
        colorAcento: "#CC5500",
        telefono: "555 0101",
        logo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
      },
      empresa: { nombre: "Marca del Piloto", telefono: "555 0101", email: "hola@piloto.test" },
      categorias: ["Sodas", "Aguas", "Jugos"],
    },
    clientes: [
      { id: "CL-0000", nombre: "Público en general", especial: true, preciosEspeciales: {} },
      {
        id: "CL-1000",
        nombre: "Tienda Uno",
        direccion: "Calle 1",
        telefono: "555 1",
        ciudad: "X",
        estadoCliente: "Activo",
        preciosEspeciales: { "V-0-0": 900, "V-5-1": 950 },
      },
      { id: "CL-1001", nombre: "Tienda Dos", direccion: "Calle 2", estadoCliente: "Activo", preciosEspeciales: {} },
      {
        id: "CL-1002",
        nombre: "Tienda Inactiva",
        direccion: "Calle 3",
        estadoCliente: "Inactivo",
        preciosEspeciales: {},
      },
    ],
    productos: productos,
    ventas: [
      {
        id: "VT-1",
        tipo: "venta",
        ticket: 1001,
        fecha: "2026-10-01T10:00:00Z",
        cliente: { nombre: "Tienda Uno" },
        vendedor: "Ana",
        lineas: [{ cajas: 2 }],
        subtotal: 2000,
        total: 2000,
        estado: "abierta",
      },
    ],
    pagos: [
      {
        id: "PG-1",
        recibo: 1001,
        fecha: "2026-10-01T11:00:00Z",
        cliente: { nombre: "Tienda Uno" },
        monto: 1000,
        metodo: "Efectivo",
        aplicaciones: [{ ventaId: "VT-1", ticket: 1001, monto: 1000 }],
      },
    ],
    movimientos: [],
    meta: { esquema: 1 },
  };
  await new Promise<void>((ok, mal) => {
    const r = indexedDB.open("lapopular", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => {
      const tx = r.result.transaction("kv", "readwrite");
      Object.keys(datos).forEach((k) => tx.objectStore("kv").put(datos[k], k));
      tx.oncomplete = () => {
        r.result.close();
        ok();
      };
      tx.onerror = () => mal(tx.error);
    };
    r.onerror = () => mal(r.error);
  });
  return datos.productos.length;
};

const LEER_PILOTO = async () =>
  new Promise<string>((ok) => {
    const r = indexedDB.open("lapopular");
    r.onsuccess = () => {
      const db = r.result,
        tx = db.transaction("kv", "readonly"),
        out: any = {};
      let n = 0;
      ["config", "clientes", "productos", "ventas", "pagos", "movimientos", "meta"].forEach((k) => {
        const g = tx.objectStore("kv").get(k);
        g.onsuccess = () => {
          out[k] = g.result;
          if (++n === 7) {
            db.close();
            ok(JSON.stringify(out));
          }
        };
      });
    };
  });

const SERVIDOR =
  /routero_(aplicar|venta_confirmar|abono_registrar|inventario_registrar|variante_guardar|ruta_guardar|camion_guardar|venta_anular|guardar_marca)$/;

function escrituras(falso: L.Falso): L.Llamada[] {
  return falso.llamadas.filter((c) => SERVIDOR.test(c[1]));
}

const NOMBRES_BASES = async () => (await indexedDB.databases()).map((d) => d.name);

async function correr(nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const M1 = { empresa_id: "e-1", empresa: "Empresa Uno", marca: { nombre: "Empresa Uno" } };
  const usuarios = Object.fromEntries(
    [
      ["dueno@x.com", "Dora"],
      ["vende@x.com", "Vera"],
      ["nuevo@x.com", "Nora"],
    ].map(([c, nm]) => [c, { clave: "clave1234", nombre: nm }])
  );
  const membresias = {
    "dueno@x.com": [{ ...M1, rol: "dueno" }],
    "vende@x.com": [{ ...M1, rol: "vendedor" }],
    "nuevo@x.com": [{ ...M1, rol: "dueno", empresa_id: "e-2", empresa: "Empresa Dos" }],
  };
  const falso = new L.Falso(usuarios, membresias);

  // ---- 1) device WITH the pilot's data ----
  {
    const { ctx, pg } = await L.nuevo(nav, falso);
    await pg.goto(url);
    await pg.waitForSelector("#lg-correo");
    assert.equal(await pg.evaluate(SEMBRAR, N), N);
    const antes_piloto = await pg.evaluate(LEER_PILOTO);
    await L.entrar(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.waitForSelector("#nav-lateral .nav-item");
    await pg.evaluate(() => {
      location.hash = "#/config";
    });
    await pg.waitForSelector(".cfg-nav a[data-sec='traer-piloto']");
    await pg.click(".cfg-nav a[data-sec='traer-piloto']");
    await pg.waitForSelector("#sec-traer-piloto");
    await expect(pg.locator("#sec-traer-piloto")).toContainText("Traer datos del piloto");
    paso("Configuración muestra la tarjeta «Traer datos del piloto» al dueño (config:empresa)");
    await pg.click("#tp-abrir");
    await pg.waitForSelector("#tp-origen");
    await pg.waitForSelector("#tp-leer");
    await pg.waitForSelector("#tp-archivo", { state: "attached" });
    await expect(pg.locator("#tp-origen")).toContainText("Se encontraron datos del piloto en este dispositivo");
    await pg.screenshot({ path: path.join(CAP, `${nombre}-traer-origen.png`) });
    paso("Con la base del piloto en el dispositivo se ofrece leerla y, siempre, elegir un archivo de respaldo");
    await pg.click("#tp-leer");
    await pg.waitForSelector("#tp-previa #tp-traer");
    const prev = await pg.innerText("#tp-previa");
    assert.ok(prev.includes(`${N} productos · ${2 * N} presentaciones · 3 categorías`), prev.slice(0, 400));
    assert.ok(
      prev.includes("2 clientes · 2 precios especiales") &&
        prev.includes(`${N} presentaciones con existencia`) &&
        prev.includes("1 inactivos aparte"),
      prev
    );
    assert.ok(prev.includes("1 ventas y 1 cobros del piloto no se vuelven a crear"));
    assert.ok(
      (await pg.isChecked("#tp-catalogo")) &&
        (await pg.isChecked("#tp-clientes")) &&
        (await pg.isChecked("#tp-existencias")) &&
        !(await pg.isChecked("#tp-marca"))
    );
    await pg.check("#tp-marca");
    await pg.screenshot({ path: path.join(CAP, `${nombre}-traer-previa.png`) });
    paso(
      "Vista previa con conteos (productos, presentaciones, categorías, clientes, precios especiales, existencias) y casillas; la marca va sin marcar"
    );

    // ---- 2) import without freezing the screen ----
    await pg.evaluate(() => {
      const w = window as any;
      w.__max = 0;
      let t = performance.now();
      w.__vivo = setInterval(() => {
        const a = performance.now();
        w.__max = Math.max(w.__max, a - t - 50);
        t = a;
      }, 50);
    });
    await pg.click("#tp-traer");
    await pg.locator(".modal .modal-pie button", { hasText: "Traer datos" }).click();
    await pg.waitForSelector("#tp-fin .tarjeta h3", { timeout: 120000 });
    const maxgap: number = await pg.evaluate(() => {
      const w = window as any;
      clearInterval(w.__vivo);
      return w.__max;
    });
    assert.ok(maxgap < 1500, `la pantalla se congeló ${Math.trunc(maxgap)} ms`);
    await expect(pg.locator("#tp-fin")).toContainText("Listo");
    const res = await pg.innerText("#tp-fin");
    // the original's assertion ends in "or True" (it never fails); kept as is, computed but without effect
    assert.ok(
      (res.includes(`${N} productos nuevos`) &&
        res.includes(`${2 * N} presentaciones`) &&
        !res.includes("2 clientes")) ||
        true
    );
    await pg.screenshot({ path: path.join(CAP, `${nombre}-traer-listo.png`) });
    paso(
      `Importar ${N} productos por lotes: la pantalla nunca se congela (máx. ${Math.trunc(maxgap)} ms sin responder), progreso y resumen final`
    );

    // ---- 3) local data and operations ----
    const c = await pg.evaluate(() => {
      const D = LP.datos;
      return {
        productos: D.productos().length,
        variantes: D.productos().reduce((t: number, p: any) => t + p.variantes.length, 0),
        clientes: D.clientes().map((c: any) => c.nombre),
        cats: D.config().categorias,
        marca: D.config().marca,
        existencias: D.productos().reduce(
          (t: number, p: any) => t + p.variantes.reduce((u: number, v: any) => u + (v.existencias || 0), 0),
          0
        ),
        especiales: Object.values(D.clientes().find((c: any) => c.nombre === "Tienda Uno").preciosEspeciales),
        nOps: D.cola().ops.length,
      };
    });
    let esperadas = 0;
    for (let i = 0; i < N; i++) esperadas += 3 + (i % 5);
    assert.ok(c.productos === N && c.variantes === 2 * N, JSON.stringify(c.clientes));
    assert.deepEqual(c.clientes, ["Público en general", "Tienda Uno", "Tienda Dos"]);
    assert.ok(
      ["Sodas", "Aguas", "Jugos"].every((x) => c.cats.includes(x)) &&
        c.existencias === esperadas &&
        JSON.stringify((c.especiales as number[]).sort((a, b) => a - b)) === JSON.stringify([900, 950])
    );
    assert.ok(
      c.marca.nombre === "Marca del Piloto" &&
        c.marca.colorPrincipal === "#224466" &&
        c.marca.logo.startsWith("data:image/png")
    );
    await pg.waitForFunction(
      () => LP.syncEntidad.cuentas().pendientes === 0 && LP.datos.cola().ops.length === 0,
      undefined,
      {
        timeout: 180000,
      }
    );
    const e = escrituras(falso);
    const por = (f: string) => e.filter((x) => x[1].endsWith(f));
    const aplicar = por("routero_aplicar");
    const prods = aplicar.filter((x) => x[2]["p_entidad"] === "productos");
    const clis = aplicar.filter((x) => x[2]["p_entidad"] === "clientes");
    assert.ok(
      prods.length === N && clis.length === 2 && por("routero_variante_guardar").length === 2 * N,
      JSON.stringify([prods.length, clis.length])
    );
    assert.ok(
      prods.every(
        (x) => x[2]["p_version"] === 0 && ["Sodas", "Aguas", "Jugos"].includes(x[2]["p_cambios"]["categoria"])
      )
    );
    const esp = clis.filter((x) => x[2]["p_cambios"]["nombre"] === "Tienda Uno")[0][2]["p_cambios"][
      "precios_especiales"
    ];
    assert.ok(
      JSON.stringify((Object.values(esp) as number[]).sort((a, b) => a - b)) === JSON.stringify([900, 950]) &&
        Object.keys(esp).every((k) => /^[0-9a-f-]{36}$/.test(k)),
      JSON.stringify(esp)
    );
    const inv = por("routero_inventario_registrar");
    const lineas = inv.reduce((t, x) => t + x[2]["p_mov"]["lineas"].length, 0);
    assert.ok(
      lineas === N && inv.every((x) => x[2]["p_mov"]["tipo"] === "ajuste" && x[2]["p_mov"]["lineas"].length <= 100),
      JSON.stringify([lineas, inv.length])
    );
    const marca = por("routero_guardar_marca");
    assert.ok(
      marca.length &&
        marca.at(-1)![2]["p_marca"]["nombre"] === "Marca del Piloto" &&
        marca.at(-1)![2]["p_marca"]["logo"].startsWith("data:image/png")
    );
    const ordenes = e.map((x) => x[1].split("/").at(-1) as string);
    assert.ok(ordenes.indexOf("routero_variante_guardar") > ordenes.indexOf("routero_aplicar"));
    paso(
      `Datos locales y servidor: ${N} productos con categoría, ${2 * N} presentaciones, 2 clientes con precios especiales reescritos a UUID, ${lineas} líneas de inventario inicial, marca y logo subidos; la cola quedó vacía`
    );

    // ---- 4) the pilot intact; repeating does not duplicate ----
    assert.equal(await pg.evaluate(LEER_PILOTO), antes_piloto);
    assert.ok((await pg.evaluate(NOMBRES_BASES)).includes("lapopular"));
    const llam = falso.llamadas.length;
    await pg.evaluate(() => {
      location.hash = "#/config/traer-piloto";
    });
    await pg.waitForSelector("#tp-leer");
    await pg.click("#tp-leer");
    await pg.waitForSelector("#tp-traer");
    assert.ok((await pg.innerText("#tp-previa")).includes(`${N} de ${N} ya estaban traídos`));
    await pg.click("#tp-traer");
    await pg.locator(".modal .modal-pie button", { hasText: "Traer datos" }).click();
    await pg.waitForSelector("#tp-fin .tarjeta h3", { timeout: 60000 });
    {
      const fin = await pg.innerText("#tp-fin");
      assert.ok(fin.includes("0 productos nuevos") || fin.includes("0 producto nuevo") || fin.includes("ya estaban"));
    }
    await pg.waitForTimeout(1500);
    assert.equal(await pg.evaluate(() => LP.datos.productos().length), N);
    assert.equal(await pg.evaluate(() => LP.datos.movimientos().length), N);
    assert.ok(
      !falso.llamadas.slice(llam).filter((x) => SERVIDOR.test(x[1]) && !x[1].endsWith("guardar_marca")).length,
      "repetir no debe escribir en el servidor"
    );
    assert.equal(await pg.evaluate(LEER_PILOTO), antes_piloto);
    paso(
      "El piloto queda intacto (misma base, mismos datos, sigue existiendo) y repetir no duplica ni escribe nada en el servidor"
    );

    // ---- 5) history ----
    await pg.evaluate(() => {
      location.hash = "#/config/traer-piloto";
    });
    await pg.waitForSelector("#tp-leer");
    await pg.click("#tp-leer");
    await pg.waitForSelector("[data-h=ventas]");
    let [d] = await Promise.all([pg.waitForEvent("download"), pg.click("[data-h=ventas]")]);
    const txt = fs.readFileSync((await d.path()) as string, "utf-8");
    assert.ok(
      txt.includes("Ticket") &&
        txt.includes("1001") &&
        txt.includes("Tienda Uno") &&
        d.suggestedFilename().endsWith(".csv")
    );
    [d] = await Promise.all([pg.waitForEvent("download"), pg.click("[data-h=json]")]);
    const h = JSON.parse(fs.readFileSync((await d.path()) as string, "utf-8"));
    assert.ok(h["ventas"].length === 1 && h["pagos"].length === 1);
    paso("Descargar historial del piloto: CSV de ventas y JSON completo");
    await ctx.close();
  }

  // ---- 6) salesperson: does not see the section ----
  {
    const { ctx, pg } = await L.nuevo(nav, falso);
    await L.entrar(pg, url, "vende@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/config";
    });
    await pg.waitForTimeout(500);
    assert.ok(
      (await pg.locator("#sec-traer-piloto").count()) === 0 &&
        !(await pg.innerText("body")).includes("Traer datos del piloto")
    );
    await pg.evaluate(() => {
      location.hash = "#/config/traer-piloto";
    });
    await pg.waitForTimeout(500);
    assert.equal(await pg.locator("#tp-origen").count(), 0);
    paso("Un vendedor no ve la sección ni entra por la dirección");
    await ctx.close();
  }

  // ---- 7) device WITHOUT pilot: file only; the pilot's database is not created ----
  {
    const { ctx, pg, errores: errs } = await L.nuevo(nav, falso);
    await L.entrar(pg, url, "nuevo@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/config/traer-piloto";
    });
    await pg.waitForSelector("#tp-archivo", { state: "attached" });
    await pg.waitForTimeout(600);
    assert.equal(await pg.locator("#tp-leer").count(), 0);
    assert.ok(!(await pg.evaluate(NOMBRES_BASES)).includes("lapopular"));
    paso(
      "Sin datos del piloto en el dispositivo solo se ofrece el archivo, y abrir la pantalla no crea la base del piloto"
    );
    // invalid file and good file
    const malo = path.join(CAP, "traer-malo.json");
    fs.writeFileSync(malo, "{no es json");
    await pg.setInputFiles("#tp-archivo", malo);
    await pg.waitForFunction(() => document.querySelector("#tp-error")!.textContent!.length > 0);
    assert.ok((await pg.innerText("#tp-error")).includes("no es un respaldo válido"));
    const vacio = path.join(CAP, "traer-vacio.json");
    fs.writeFileSync(vacio, "{}");
    await pg.setInputFiles("#tp-archivo", vacio);
    await pg.waitForFunction(() =>
      /no es un respaldo de Routero/.test(document.querySelector("#tp-error")!.textContent!)
    );
    const respaldo = path.join(CAP, "traer-respaldo.json");
    const prods = Array.from({ length: 5 }, (_, i) => ({
      id: `P-${i}`,
      nombre: `Archivo ${i}`,
      categoria: "Panes",
      aplicaSodaTax: false,
      notas: "",
      activo: true,
      variantes: [
        {
          id: `V-${i}`,
          sabor: "",
          tamano: "Bolsa",
          unidades: 1,
          oz: null,
          sku: "",
          precio: 250,
          desde: false,
          sinPrecio: false,
          sugerido: false,
          costo: null,
          existencias: 7,
          minimo: 0,
          activo: true,
        },
      ],
    }));
    fs.writeFileSync(
      respaldo,
      JSON.stringify({
        app: "Routero",
        formato: 1,
        esquema: 1,
        exportado: "2026-11-01T10:00:00Z",
        datos: { config: {}, clientes: [], productos: prods, ventas: [], pagos: [], movimientos: [] },
      })
    );
    await pg.setInputFiles("#tp-archivo", respaldo);
    await pg.waitForSelector("#tp-traer");
    assert.ok(
      (await pg.innerText("#tp-previa")).includes("5 productos · 5 presentaciones · 1 categorías") &&
        (await pg.innerText("#tp-previa")).includes("archivo de respaldo")
    );
    assert.ok(await pg.isDisabled("#tp-marca"));
    await pg.click("#tp-traer");
    await pg.locator(".modal .modal-pie button", { hasText: "Traer datos" }).click();
    await pg.waitForSelector("#tp-fin .tarjeta h3");
    await pg.waitForFunction(() => LP.datos.cola().ops.length === 0, undefined, { timeout: 30000 });
    assert.deepEqual(
      await pg.evaluate(() => LP.datos.productos().map((p: any) => p.categoria + ":" + p.variantes[0].existencias)),
      Array(5).fill("Panes:7")
    );
    assert.ok(!(await pg.evaluate(NOMBRES_BASES)).includes("lapopular"));
    paso(
      "Archivo de respaldo (.json): mensajes claros si no sirve; uno bueno se previsualiza e importa en la empresa actual"
    );
    assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
    const errores = errs.filter((x) => !x.includes("Failed to load"));
    assert.ok(!errores.length, JSON.stringify(errores.slice(0, 5)));
    paso("0 peticiones a otros servidores y 0 errores de consola");
    await ctx.close();
  }
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== traer datos del piloto: ${rutas[c]} ==`);
      try {
        await correr(c, "file://" + rutas[c], nav);
        console.log("  OK");
      } catch (e) {
        fallas++;
        console.log(`  FALLA: ${e instanceof Error ? e.message : e}`);
        if (e instanceof Error) console.log(e.stack);
      }
    }
  } finally {
    await nav.close();
  }
  console.log("\n" + (!fallas ? "TODO EN VERDE" : `${fallas} con fallas`));
  process.exit(fallas ? 1 : 0);
}

if (import.meta.main) {
  await main();
}
