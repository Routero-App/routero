/*
  pruebas/servidor_pages.mts — serves a folder (dist/sitio by default) with the headers of ITS _headers file, as Cloudflare Pages will,
  to test the security policy (CSP) without publishing.
    Usage:  node pruebas/servidor_pages.mts [folder] [port]      (127.0.0.1 only)
    From a test:  const { url, cerrar } = await servidor(folder); ...; await cerrar()
    cabecerasPublicadas(folder) → rules of the _headers file ({path: {header: value}})
    cabecerasFuente()           → the ones in herramientas/cabeceras.js (the single source; node herramientas/cabeceras.js --json)
  Talks to neither Cloudflare nor any Supabase.
*/
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { archivoDe, escuchar, servirArchivo, type Servidor } from "./ayuda_servidor.mts";

export const RAIZ = path.resolve(import.meta.dirname, "..");
export const SITIO = path.join(RAIZ, "dist", "sitio");

export type Reglas = Record<string, Record<string, string>>;

/** Reads a _headers file (Cloudflare Pages format): a line with the path and below it '  Name: value'. */
export function leerHeaders(texto: string): Reglas {
  const reglas: Reglas = {};
  let actual: Record<string, string> | null = null;
  texto.split(/\r?\n/).forEach((linea, n) => {
    if (!linea.trim() || linea.trimStart().startsWith("#")) return;
    if (!/^\s/.test(linea)) {
      actual = reglas[linea.trim()] ??= {};
      return;
    }
    const m = /^\s+([A-Za-z0-9-]+):\s*(.*)$/.exec(linea);
    if (!actual || !m) throw new Error(`_headers line ${n + 1} invalid: ${JSON.stringify(linea)}`);
    actual[m[1]] = m[2].trim();
  });
  return reglas;
}

export function cabecerasPublicadas(carpeta?: string): Reglas {
  return leerHeaders(fs.readFileSync(path.join(carpeta || SITIO, "_headers"), "utf8"));
}

export function cabecerasFuente(): Reglas {
  return JSON.parse(
    execFileSync("node", [path.join(RAIZ, "herramientas", "cabeceras.js"), "--json"], { encoding: "utf8" })
  );
}

/** _headers paths: literals and * (splat) as in Cloudflare Pages (no :placeholders, which we don't use). */
export function coincide(patron: string, ruta: string): boolean {
  const re = patron.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*");
  return new RegExp("^(?:" + re + ")$").test(ruta);
}

export async function servidor(carpeta?: string, puerto = 0): Promise<Servidor> {
  const raiz = carpeta || SITIO;
  const reglas = cabecerasPublicadas(raiz);
  return escuchar((req, res) => {
    const pedido = req.url || "/";
    const ruta = pedido.split("?")[0].split("#")[0];
    const extra: Record<string, string> = {};
    for (const [patron, cab] of Object.entries(reglas)) if (coincide(patron, ruta)) Object.assign(extra, cab);
    servirArchivo(res, archivoDe(raiz, pedido), extra);
  }, puerto);
}

if (import.meta.main) {
  const s = await servidor(process.argv[2], Number(process.argv[3] || 0));
  console.log(s.url);
}
