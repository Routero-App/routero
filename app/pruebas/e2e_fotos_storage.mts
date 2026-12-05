/* Two independent devices: real queue, private photos, viewer and offline IndexedDB copy.
   Supabase simulated in memory. It never allows requests to real projects. */
import assert from "node:assert/strict";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { IDIOMA_ES } from "./idioma_es.mts";
import { servidorEstatico } from "./ayuda_servidor.mts";
import { rutaIndex, RAIZ_INDEX } from "./ayuda_pagina.mts";
import { INIT as SEMILLA_REAL, rutasFotos } from "./semilla_la_popular.mts"; // the pilot's real catalog as fixture (privado/la-popular/)

declare const LP: any; // page global of the app
declare const fsrv: any; // in-memory fake Supabase state (window.fsrv, set by SETUP)
declare const fotoSesion: any; // fake session (window.fotoSesion, set by SETUP)

const EMP = "e0000000-0000-4000-8000-000000000001";
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const SETUP = async (estado: any) => {
  (window as any).fsrv = estado || {
    filas: [],
    archivos: {},
    rev: 0,
    peticiones: [],
    subidas: 0,
    descargas: 0,
    perder: true,
  };
  const s = fsrv;
  const sb = {
    storage: {
      from: (bucket: string) => {
        if (bucket !== "routero-fotos") throw Error("bucket incorrecto");
        return {
          upload: async (ruta: string, blob: Blob, opciones: any) => {
            s.subidas++;
            if (opciones.upsert) throw Error("no sobrescribir");
            if (s.archivos[ruta]) {
              if (s.perder) throw Error("respuesta de Storage perdida");
              return { error: { statusCode: 409, message: "ResourceAlreadyExists" } };
            }
            s.archivos[ruta] = await new Promise((ok, mal) => {
              const r = new FileReader();
              r.onload = () => ok(r.result);
              r.onerror = mal;
              r.readAsDataURL(blob);
            });
            if (s.perder) throw Error("respuesta de Storage perdida");
            return { data: { path: ruta } };
          },
          download: async (ruta: string) => {
            s.descargas++;
            if (!navigator.onLine) throw Error("sin red");
            if (!s.archivos[ruta]) return { error: { message: "no existe" } };
            return { data: await (await fetch(s.archivos[ruta])).blob() };
          },
        };
      },
    },
    rpc: (nombre: string, a: any) => ({
      abortSignal: async () => {
        s.peticiones.push({ nombre, args: JSON.parse(JSON.stringify(a)) });
        if (nombre === "routero_choferes") return { data: [] };
        if (nombre === "routero_sync_compacto")
          return {
            data: {
              estado: "ok",
              tope: s.rev,
              corte: new Date().toISOString(),
              cambios: a.p_modo === "inicial" ? s.filas : [],
              siguiente: null,
            },
          };
        if (nombre === "routero_filas")
          return {
            data: {
              estado: "ok",
              revision: s.rev,
              hay_mas: false,
              cambios: s.filas.filter((f: any) => f.entidad === a.p_entidad && a.p_ids.includes(f.id)),
            },
          };
        if (nombre === "routero_cambios_desde")
          return {
            data: {
              estado: "ok",
              revision: s.rev,
              hay_mas: false,
              cambios: s.filas.filter((f: any) => f.revision > a.p_revision),
            },
          };
        let entidad,
          id,
          datos,
          extra = {};
        if (nombre === "routero_aplicar") {
          entidad = a.p_entidad;
          id = a.p_id;
          datos = a.p_cambios;
        } else if (nombre === "routero_variante_guardar") {
          entidad = "variantes";
          id = a.p_variante.id;
          datos = a.p_variante.datos || {};
          extra = {
            producto_id: a.p_variante.producto_id,
            precio_centavos: a.p_variante.precio_centavos,
            activo: true,
          };
        } else throw Error("RPC inesperada " + nombre);
        if (datos.foto && !datos.foto.startsWith("storage:")) throw Error("bytes en la RPC");
        const vieja = s.filas.find((f: any) => f.entidad === entidad && f.id === id);
        const fila = {
          ...(vieja ? vieja.fila : {}),
          ...extra,
          id,
          datos: { ...(vieja ? vieja.fila.datos : {}), ...datos },
          version: (vieja ? vieja.fila.version : 0) + 1,
        };
        s.filas = s.filas.filter((f: any) => !(f.entidad === entidad && f.id === id));
        s.filas.push({ entidad, id, fila, revision: ++s.rev, baja: false });
        return { data: { estado: "aplicada", version: fila.version, revision: s.rev } };
      },
    }),
  };
  (window as any).fotoSesion = {
    empresaId: "e0000000-0000-4000-8000-000000000001",
    usuarioId: "a0000000-0000-4000-8000-000000000001",
    rol: "dueno",
  };
  LP.login = { activo: true, sesion: () => fotoSesion, cliente: () => sb };
  await LP.syncEntidad.iniciar();
  await LP.syncEntidad.abrir();
};

async function contexto(nav: Browser, url: string): Promise<{ ctx: BrowserContext; p: Page }> {
  const ctx = await nav.newContext({ viewport: { width: 1194, height: 834 } });
  await ctx.addInitScript(
    SEMILLA_REAL +
      IDIOMA_ES +
      "window.LP_SIN_LOGIN=true;window.LP_SIN_SPLASH=true;window.LP_SIN_ASISTENTE=true; window.LP_SIN_GUIA = true;window.LP_SIN_SW=true;"
  );
  await rutasFotos(ctx);
  // Blocks any real backend even if the app's start-up changes.
  await ctx.route("**/*.supabase.co/**", (r) => r.abort());
  const p = await ctx.newPage();
  await p.goto(url);
  await p.waitForSelector("body.listo");
  return { ctx, p };
}

async function main(): Promise<void> {
  rutaIndex(); // renders app/out if needed (the app page now comes from Next)
  const { puerto, cerrar } = await servidorEstatico(RAIZ_INDEX);
  try {
    const nav = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    try {
      const url = `http://127.0.0.1:${puerto}/index.html`;
      const { ctx: c1, p: p1 } = await contexto(nav, url);
      await p1.evaluate(SETUP, null);
      const ids: { p: string; v: string } = await p1.evaluate(async (png) => {
        const p = LP.datos.guardarProducto({
          nombre: "Producto Foto",
          categoria: "General",
          foto: png,
          variantes: [{ tamano: "Unidad", foto: png, precio: 100, existencias: 0 }],
        });
        await LP.syncEntidad.sincronizar();
        return { p: p.id, v: p.variantes[0].id };
      }, PNG);
      assert.ok(await p1.evaluate(() => LP.datos.cola().ops.some((o: any) => o.estado === "pendiente")));
      await p1.evaluate(async () => {
        fsrv.perder = false;
        await LP.syncEntidad.sincronizar();
      });
      await p1.waitForFunction(() => LP.datos.cola().ops.length === 0);
      const estado = await p1.evaluate(() => fsrv);
      assert.equal(Object.keys(estado.archivos).length, 2);
      assert.ok(estado.subidas >= 3); // product + lost response/retry + presentation
      assert.ok(!JSON.stringify(estado.peticiones).includes("base64"));
      const { ctx: c2, p: p2 } = await contexto(nav, url);
      await p2.evaluate(SETUP, estado);
      await p2.waitForFunction((id) => !!LP.datos.producto(id), ids.p);
      const referencia: string = await p2.evaluate((id) => LP.datos.producto(id).foto, ids.p);
      assert.ok(referencia.startsWith("storage:" + EMP));
      assert.ok((await p2.evaluate((id) => LP.datos.variante(id).variante.foto, ids.v)).startsWith("storage:"));
      await p2.evaluate((id) => {
        const p = LP.datos.producto(id),
          el = document.createElement("div");
        el.id = "prueba-foto";
        el.style.cssText = "position:fixed;right:40px;top:180px;z-index:90";
        el.innerHTML = LP.fotos.miniaturaHtml(p, null, 48);
        document.body.appendChild(el);
        LP.fotos.enlazar(el);
      }, ids.p);
      await p2.waitForFunction(
        () => ((document.querySelector("#prueba-foto img") as HTMLImageElement | null)?.naturalWidth ?? 0) > 0
      );
      await p2.click("#prueba-foto img");
      await p2.waitForSelector(".foto-visor img");
      await p2.locator(".modal .modal-x").click();
      const descargadas: number = await p2.evaluate(() => fsrv.descargas);
      assert.ok(descargadas >= 1);
      // The downloaded copy lives in memory only: a second load of the same reference is served from memory (no new download)...
      assert.equal(await p2.evaluate((ref) => LP.fotosStorage.cargar(ref), referencia), PNG);
      assert.equal(await p2.evaluate(() => fsrv.descargas), descargadas, "same page: memory copy, no new download");
      // ...another company in the same tab never sees it...
      await p2.evaluate(() => {
        fotoSesion.empresaId = "e0000000-0000-4000-8000-000000000002";
      });
      assert.equal(await p2.evaluate((ref) => LP.fotosStorage.cargar(ref), referencia), "");
      // ...and a reload keeps nothing on the device: offline, the photo cannot be shown; online it is downloaded again.
      await p2.reload();
      await p2.waitForSelector("body.listo");
      estado.descargas = 0;
      await p2.evaluate(SETUP, estado);
      await c2.setOffline(true);
      await assert.rejects(
        p2.evaluate((ref) => LP.fotosStorage.cargar(ref), referencia),
        /sin red/
      );
      assert.equal(
        await p2.evaluate(() => fsrv.descargas),
        1,
        "offline: one attempt that went to the server (no device copy)"
      );
      assert.deepEqual(
        await p2.evaluate(async () => (await indexedDB.databases()).map((d) => d.name)),
        [],
        "no IndexedDB photo cache"
      );
      await c2.setOffline(false);
      assert.equal(await p2.evaluate((ref) => LP.fotosStorage.cargar(ref), referencia), PNG);
      assert.equal(await p2.evaluate(() => fsrv.descargas), 2, "online again: a second attempt, the real download");
      console.log(
        "✓ Dos dispositivos: fotos producto/presentación, respuesta perdida, visor, copia solo en memoria (nada en el dispositivo) y aislamiento"
      );
      await c1.close();
      await c2.close();
    } finally {
      await nav.close();
    }
  } finally {
    await cerrar();
  }
}

if (import.meta.main) {
  await main();
}
