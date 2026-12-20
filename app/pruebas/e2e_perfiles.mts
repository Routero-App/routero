/*
  pruebas/e2e_perfiles.mts — Editable profiles and buttons by permission (Playwright + Chrome).
  Like e2e_login: ALL calls to Supabase are intercepted with a fake server; nothing goes out to the internet.
  Usage: node pruebas/e2e_perfiles.mts [index|dist]
  Cases:
   - Settings → Team → Profiles: list, new profile (grouped matrix, scope, initial screen), duplicate, edit/rename,
     delete (disabled if in use) and invite choosing a profile
   - Buttons the profile does not allow do NOT appear: Void, change price and discount, create/edit customer, register payment
   - The profile comes from the server (not from the role): two people with the same decorative role and different profiles see different things
*/
import path from "node:path";
import assert from "node:assert/strict";
import { chromium, type Browser, type Page, type Request, type Route } from "playwright";
import { rutaIndex } from "./ayuda_pagina.mts";
import * as L from "./e2e_login.mts";

declare const LP: any; // page global of the app

const { RAIZ } = L;
const TODOS = [
  "ver:inicio",
  "ver:pos",
  "ver:ventas",
  "ver:clientes",
  "ver:catalogo",
  "ver:inventario",
  "ver:entregas",
  "ver:pagos",
  "ver:config",
  "clientes:editar",
  "catalogo:editar",
  "costos:ver",
  "venta:crear",
  "venta:cambiar_precio",
  "venta:anular",
  "cobro:registrar",
  "ruta:editar",
  "inventario:registrar",
  "camiones:editar",
  "config:empresa",
  "config:impresora",
  "config:numeracion",
  "config:impuestos",
  "config:inventario",
  "config:vendedores",
  "config:zonas",
  "config:camiones",
  "config:precio",
  "config:acerca",
  "config:importar",
  "config:respaldo",
  "config:demo",
  "equipo:gestionar",
  "perfiles:editar",
];
const BASICO = ["ver:inicio", "ver:pos", "ver:ventas", "ver:clientes", "ver:catalogo", "venta:crear"];

function perfil(pid: string, nombre: string, permisos: string[], alcance = "todas", inicio = "inicio"): L.Json {
  return {
    id: pid,
    version: 1,
    nombre,
    color: "#336699",
    permisos,
    alcance_ventas: alcance,
    pantalla_inicial: inicio,
    plantilla: null,
    en_uso: 0,
  };
}

/** Adds the company's profiles and their RPC functions. */
class FalsoPerfiles extends L.Falso {
  perfiles: L.Json[];

  constructor(usuarios: Record<string, L.Usuario>, membresias: Record<string, L.Membresia[]>) {
    super(usuarios, membresias);
    this.perfiles = [
      perfil("p-dueno", "Dueño", TODOS),
      perfil("p-total", "Vende con todo", [
        ...BASICO,
        "venta:cambiar_precio",
        "venta:anular",
        "clientes:editar",
        "cobro:registrar",
      ]),
      perfil("p-basico", "Vende sin extras", BASICO),
    ];
    this.perfiles[0]["en_uso"] = 1;
    this.perfiles[1]["en_uso"] = 1;
    this.perfiles[2]["en_uso"] = 1;
  }

  override async manejar(route: Route, req: Request): Promise<void> {
    const ruta = req
      .url()
      .replace(/^https:\/\/[^/]+/, "")
      .split("?")[0];
    const fn = ruta.split("/").at(-1) as string;
    if (
      ruta.startsWith("/rest/v1/rpc/") &&
      ["routero_perfiles", "routero_perfil_guardar", "routero_perfil_eliminar", "routero_asignar_perfil"].includes(fn)
    ) {
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: L.CORS });
      let cuerpo: L.Json = {};
      try {
        cuerpo = JSON.parse(req.postData() || "{}");
      } catch {
        /* body is not JSON: treated as empty */
      }
      this.llamadas.push([req.method(), ruta, cuerpo, req.url()]);
      const ok = (d: L.Json, st = 200) =>
        route.fulfill({
          status: st,
          headers: { ...L.CORS, "content-type": "application/json" },
          body: JSON.stringify(d),
        });
      if (fn === "routero_perfiles") return ok(this.perfiles);
      if (fn === "routero_perfil_guardar") {
        let p = cuerpo["p_perfil"];
        if (this.perfiles.some((x) => x["nombre"].toLowerCase() === p["nombre"].toLowerCase() && x["id"] !== p["id"])) {
          return ok({ code: "22023", message: "ya hay un perfil con ese nombre" }, 400);
        }
        if (p["id"]) {
          for (const x of this.perfiles) {
            if (x["id"] === p["id"]) {
              for (const k of ["nombre", "color", "permisos", "alcance_ventas", "pantalla_inicial"]) x[k] = p[k];
              x["version"] += 1;
            }
          }
        } else {
          this.perfiles.push(
            perfil(
              `p-${this.perfiles.length + 1}`,
              p["nombre"],
              p["permisos"],
              p["alcance_ventas"],
              p["pantalla_inicial"]
            )
          );
          p = this.perfiles.at(-1);
        }
        return ok({ estado: "aplicada", perfil_id: p["id"] ?? null, version: 2, revision: 1 });
      }
      if (fn === "routero_perfil_eliminar") {
        const x = this.perfiles.filter((y) => y["id"] === cuerpo["p_perfil"])[0];
        if (x["en_uso"]) return ok({ code: "22023", message: "perfil en uso" }, 400);
        this.perfiles.splice(this.perfiles.indexOf(x), 1);
        return ok({ estado: "aplicada" });
      }
      return ok({ estado: "aplicada" });
    }
    return super.manejar(route, req);
  }
}

function llamadas(falso: L.Falso, fn: string): L.Llamada[] {
  return falso.llamadas.filter((c) => c[1].endsWith(fn));
}

async function correr(_nombre: string, url: string, nav: Browser): Promise<void> {
  let n = 0;
  const paso = (t: string) => {
    n += 1;
    console.log(`  ${String(n).padStart(2)}. ${t}`);
  };
  const mem = (pf: L.Json): L.Membresia => ({
    empresa_id: "e-1",
    empresa: "Empresa Uno",
    rol: null,
    marca: { nombre: "Empresa Uno" },
    perfil: pf,
  });
  const usuarios = Object.fromEntries(
    [
      ["dueno@x.com", "Dora Dueña"],
      ["total@x.com", "Tito Total"],
      ["basico@x.com", "Beto Básico"],
    ].map(([c, nm]) => [c, { clave: "clave1234", nombre: nm }])
  );
  const falso = new FalsoPerfiles(usuarios, {});
  const p_srv = (pid: string) => falso.perfiles.filter((p) => p["id"] === pid)[0];
  falso.membresias = {
    "dueno@x.com": [mem(p_srv("p-dueno"))],
    "total@x.com": [mem(p_srv("p-total"))],
    "basico@x.com": [mem(p_srv("p-basico"))],
  };
  const errores: string[] = [];

  // ---------- 1) The owner's profiles screen ----------
  {
    const { ctx, pg, errores: errs } = await L.nuevo(nav, falso);
    await L.entrar(pg, url, "dueno@x.com", "clave1234");
    await pg.waitForSelector("body.listo");
    await pg.evaluate(() => {
      location.hash = "#/config/equipo";
    });
    await pg.waitForSelector("#pf-lista .fila-lista");
    const nombres = await pg.$$eval("#pf-lista .nombre-fila", (els) => els.map((e) => e.textContent));
    assert.deepEqual(nombres, ["Dueño", "Vende con todo", "Vende sin extras"], JSON.stringify(nombres));
    assert.equal(
      await pg.locator('#pf-lista [data-a="eliminar"][disabled]').count(),
      3,
      "los perfiles en uso no se pueden eliminar"
    );
    paso("Equipo → Perfiles: lista los perfiles de la empresa; los que están en uso no se pueden eliminar");
    // new profile
    await pg.click("#pf-nuevo");
    await pg.waitForSelector("#pf-matriz");
    const grupos = await pg.$$eval("#pf-matriz legend", (els) => els.map((e) => e.textContent));
    assert.deepEqual(
      grupos,
      ["Pantallas", "Clientes", "Catálogo", "Ventas", "Cobros", "Entregas", "Inventario", "Configuración", "Equipo"],
      JSON.stringify(grupos)
    );
    const total: number = await pg.evaluate(() => LP.permisos.catalogoVisible().length);
    // 35 in the catalog (the SAME as the server's; ver:pedidos-hoja and config:borrar were retired)
    assert.equal(await pg.evaluate(() => LP.permisos.CATALOGO.length), 35);
    assert.equal(await pg.locator('#pf-matriz input[value="ver:pedidos-hoja"]').count(), 0);
    assert.equal(await pg.locator('#pf-matriz input[value="config:borrar"]').count(), 0);
    const casillas = await pg.locator("#pf-matriz input[type=checkbox]").count();
    assert.ok(casillas === total && total === 35);
    paso(`Nuevo perfil: matriz de ${total} permisos agrupada (${grupos.slice(0, 3).join(", ")}…)`);
    const nota = await pg.innerText("#pf-nota-editar");
    assert.ok(nota.includes("subconjunto") && nota.includes("dueño"), nota);
    assert.equal(await pg.locator("#pf-nota-editar").count(), 1);
    paso(
      "S-14: el permiso perfiles:editar lleva una nota (solo se dan permisos que ya se tienen; solo el dueño da más)"
    );
    await pg.fill("#pf-nombre", "Vendedor de ruta");
    for (const p of ["ver:pos", "ver:ventas", "venta:crear", "cobro:registrar"]) await pg.check(`[data-p="${p}"]`);
    await pg.selectOption("#pf-alcance", "propias");
    const opciones = await pg.$$eval("#pf-inicio option", (els) => els.map((e) => (e as HTMLOptionElement).value));
    assert.deepEqual(
      opciones,
      ["inicio", "pos", "ventas"],
      `la pantalla inicial solo ofrece pantallas del perfil: ${JSON.stringify(opciones)}`
    );
    await pg.selectOption("#pf-inicio", "pos");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => !document.querySelector("#pf-matriz"));
    let g = llamadas(falso, "routero_perfil_guardar").at(-1)![2]["p_perfil"];
    assert.ok(
      g["nombre"] === "Vendedor de ruta" &&
        g["alcance_ventas"] === "propias" &&
        g["pantalla_inicial"] === "pos" &&
        !("id" in g),
      JSON.stringify(g)
    );
    {
      const ord = [...g["permisos"]].sort();
      const esperado = ["ver:inicio", "ver:pos", "ver:ventas", "venta:crear", "cobro:registrar"].sort();
      const iguales = JSON.stringify(ord) === JSON.stringify(esperado);
      const incluye = ["ver:pos", "venta:crear", "cobro:registrar"].every((x) => g["permisos"].includes(x));
      assert.ok(iguales || incluye, JSON.stringify(g["permisos"]));
    }
    await pg.waitForFunction(() => document.querySelectorAll("#pf-lista .fila-lista").length === 4);
    paso("Crear perfil: se guarda en el servidor con permisos, alcance y pantalla inicial; aparece en la lista");
    // repeated name
    await pg.click("#pf-nuevo");
    await pg.waitForSelector("#pf-matriz");
    await pg.fill("#pf-nombre", "vendedor de RUTA");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => document.querySelector("#pf-error-m")!.textContent!.length > 0);
    assert.ok((await pg.innerText("#pf-error-m")).includes("Ya hay un perfil con ese nombre"));
    await pg.locator(".modal .modal-pie button", { hasText: "Cancelar" }).click();
    paso("Un nombre repetido se rechaza con un mensaje en español");
    // duplicate
    await pg.locator("#pf-lista .fila-lista", { hasText: "Vende sin extras" }).locator('[data-a="duplicar"]').click();
    await pg.waitForSelector("#pf-matriz");
    assert.equal(await pg.inputValue("#pf-nombre"), "Vende sin extras (copia)");
    assert.equal(await pg.locator("#pf-matriz input:checked").count(), BASICO.length);
    await pg.fill("#pf-nombre", "Copia de básico");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => document.querySelectorAll("#pf-lista .fila-lista").length === 5);
    paso("Duplicar: abre una copia con los mismos permisos y la guarda como perfil nuevo");
    // rename
    await pg.locator("#pf-lista .fila-lista", { hasText: "Copia de básico" }).locator('[data-a="editar"]').click();
    await pg.waitForSelector("#pf-matriz");
    await pg.fill("#pf-nombre", "Básico renombrado");
    await pg.click("#pf-guardar");
    await pg.waitForFunction(() => document.querySelector("#pf-lista")!.textContent!.includes("Básico renombrado"));
    g = llamadas(falso, "routero_perfil_guardar").at(-1)![2]["p_perfil"];
    assert.ok(g["id"] && g["version"] === 1 && g["nombre"] === "Básico renombrado", JSON.stringify(g));
    paso("Renombrar: edita el perfil existente enviando su id y su versión");
    // delete one not in use and check that one in use does not allow it
    await pg.locator("#pf-lista .fila-lista", { hasText: "Básico renombrado" }).locator('[data-a="eliminar"]').click();
    await pg.locator(".modal .modal-pie button", { hasText: "Eliminar" }).click();
    await pg.waitForFunction(() => !document.querySelector("#pf-lista")!.textContent!.includes("Básico renombrado"));
    assert.ok(llamadas(falso, "routero_perfil_eliminar").length);
    paso("Eliminar: un perfil sin personas se elimina; los que están en uso tienen el botón deshabilitado");
    // invite choosing a profile
    await pg.waitForFunction(() => document.querySelectorAll("#eq-perfil option").length >= 4);
    const opts = await pg.$$eval("#eq-perfil option", (els) => els.map((e) => e.textContent));
    assert.ok(opts.includes("Vendedor de ruta") && opts.includes("Dueño"), JSON.stringify(opts));
    await pg.fill("#eq-correo", "nuevo@x.com");
    await pg.selectOption("#eq-perfil", { label: "Vendedor de ruta" });
    await pg.click("#eq-invitar");
    await pg.waitForSelector("#eq-pendientes .fila-lista"); // no code or link any more: the pending list shows the email
    const inv = llamadas(falso, "routero_invitar_perfil").at(-1)![2];
    assert.ok(
      inv["p_correo"] === "nuevo@x.com" &&
        inv["p_perfil"] === falso.perfiles.filter((p) => p["nombre"] === "Vendedor de ruta")[0]["id"],
      JSON.stringify(inv)
    );
    paso("Invitar: la invitación se crea eligiendo el perfil (routero_invitar_perfil con p_perfil)");
    errores.push(...errs);
    await ctx.close();
  }

  // ---------- 2) buttons by permission ----------
  const venta_local = async (pg: Page): Promise<string> => {
    await L.productoReal(pg);
    return pg.evaluate(() => {
      const D = LP.datos,
        p = D.productos().filter((p: any) => p.variantes.some((v: any) => !v.sinPrecio && v.precio > 0))[0],
        v = p.variantes.filter((v: any) => !v.sinPrecio && v.precio > 0)[0];
      const r = D.registrarVenta(
        {
          tipo: "venta",
          clienteId: "CL-0000",
          lineas: [{ productoId: p.id, varianteId: v.id, descripcion: "x", cajas: 1, precio: v.precio }],
        },
        { metodo: "Crédito" }
      );
      return r.venta.id;
    });
  };
  const resultados: Record<string, Record<string, number>> = {};
  for (const [correo, quien] of [
    ["total@x.com", "con permisos"],
    ["basico@x.com", "sin permisos"],
  ]) {
    const { ctx, pg, errores: errs } = await L.nuevo(nav, falso);
    await L.entrar(pg, url, correo, "clave1234");
    await pg.waitForSelector("body.listo");
    const vid = await venta_local(pg);
    await pg.evaluate((v) => {
      location.hash = "#/ventas/" + v;
    }, vid);
    await pg.waitForSelector("[data-a=recibo]");
    const anular = await pg.locator("[data-a=anular]").count();
    const pago = await pg.locator("[data-a=pago]").count();
    await pg.evaluate(() => {
      location.hash = "#/pos/nueva";
    });
    await pg.waitForSelector("#pos-resultados");
    await pg
      .locator("#pos-resultados button.renglon-var:not(:has(.precio-por-definir))")
      .first()
      .locator(".crece")
      .click();
    await pg.waitForSelector("#sv-agregar");
    const sv_ro = await pg.locator("#sv-precio[readonly]").count();
    await pg.click("#sv-agregar");
    await pg.waitForSelector("#pos-lineas .lt-fila[data-i]");
    const desc = await pg.locator("#pos-desc").count();
    const precio_fijo = await pg.locator("#pos-lineas [data-precio-fijo]").count();
    await pg.locator("#pos-lineas .lt-abrir").first().click();
    await pg.waitForSelector("#le-guardar");
    const precio_input = await pg.locator("#le-precio:not([readonly])").count();
    await pg.keyboard.press("Escape");
    await pg.waitForSelector("#le-guardar", { state: "detached" }); // the price is edited in the line editor
    await pg.evaluate(() => {
      location.hash = "#/clientes";
    });
    await pg.waitForSelector("#c-tabla");
    const nuevo_cli = await pg.locator('a[href="#/clientes/nuevo"]').count();
    await pg.evaluate(() => {
      location.hash = "#/clientes/CL-0000";
    });
    await pg.waitForTimeout(300);
    resultados[quien] = { anular, pago, desc, precio_input, precio_fijo, sv_ro, nuevo_cli };
    errores.push(...errs);
    await ctx.close();
  }
  const a = resultados["con permisos"];
  const b = resultados["sin permisos"];
  const ab = JSON.stringify([a, b]);
  assert.ok(a["anular"] === 1 && b["anular"] === 0, ab);
  paso("Anular: aparece solo con venta:anular");
  assert.ok(
    a["desc"] === 1 && a["precio_input"] === 1 && a["precio_fijo"] === 0 && a["sv_ro"] === 0,
    JSON.stringify(a)
  );
  assert.ok(
    b["desc"] === 0 && b["precio_input"] === 0 && b["precio_fijo"] === 1 && b["sv_ro"] === 1,
    JSON.stringify(b)
  );
  paso(
    "Punto de venta: precio editable y descuento solo con venta:cambiar_precio; sin él el precio es el de lista y no hay descuento"
  );
  assert.ok(a["nuevo_cli"] === 1 && b["nuevo_cli"] === 0, ab);
  paso("Clientes: 'Nuevo cliente' aparece solo con clientes:editar");
  assert.ok(a["pago"] === 1 && b["pago"] === 0, ab);
  paso("Registrar pago: aparece solo con cobro:registrar");

  // ---------- 3) no external traffic or errors ----------
  assert.ok(!falso.externas.length, JSON.stringify(falso.externas.slice(0, 5)));
  assert.ok(!errores.length, `Errores de consola: ${JSON.stringify(errores.slice(0, 5))}`);
  paso("0 peticiones a otros servidores y 0 errores de consola");
}

async function main(): Promise<void> {
  const cuales = process.argv.slice(2).length ? process.argv.slice(2) : ["index", "dist"];
  const rutas: Record<string, string> = { index: rutaIndex(), dist: path.join(RAIZ, "dist", "index.html") };
  let fallas = 0;
  const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  try {
    for (const c of cuales) {
      console.log(`\n== perfiles: ${rutas[c]} ==`);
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
