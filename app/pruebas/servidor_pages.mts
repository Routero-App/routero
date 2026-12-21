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
export function leerHeaders(text: string): Reglas {
  const rules: Reglas = {};
  let current: Record<string, string> | null = null;
  text.split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.trimStart().startsWith("#")) return;
    if (!/^\s/.test(line)) {
      current = rules[line.trim()] ??= {};
      return;
    }
    const m = /^\s+([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (!current || !m) throw new Error(`_headers line ${n + 1} invalid: ${JSON.stringify(line)}`);
    current[m[1]] = m[2].trim();
  });
  return rules;
}

export function cabecerasPublicadas(folder?: string): Reglas {
  return leerHeaders(fs.readFileSync(path.join(folder || SITIO, "_headers"), "utf8"));
}

export function cabecerasFuente(): Reglas {
  return JSON.parse(
    execFileSync("node", [path.join(RAIZ, "herramientas", "cabeceras.js"), "--json"], { encoding: "utf8" })
  );
}

/** _headers paths: literals and * (splat) as in Cloudflare Pages (no :placeholders, which we don't use). */
export function coincide(pattern: string, route: string): boolean {
  const re = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*");
  return new RegExp("^(?:" + re + ")$").test(route);
}

export async function servidor(folder?: string, port = 0): Promise<Servidor> {
  const root = folder || SITIO;
  const rules = cabecerasPublicadas(root);
  return escuchar((req, res) => {
    const order = req.url || "/";
    const route = order.split("?")[0].split("#")[0];
    const extra: Record<string, string> = {};
    for (const [pattern, header] of Object.entries(rules)) if (coincide(pattern, route)) Object.assign(extra, header);
    servirArchivo(res, archivoDe(root, order), extra);
  }, port);
}

if (import.meta.main) {
  const s = await servidor(process.argv[2], Number(process.argv[3] || 0));
  console.log(s.url);
}
