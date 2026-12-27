/*
  tests/pages_server.mts — serves a folder (dist/sitio by default) with the headers of ITS _headers file, as Cloudflare Pages will,
  to test the security policy (CSP) without publishing.
    Usage:  node tests/pages_server.mts [folder] [port]      (127.0.0.1 only)
    From a test:  const { url, cerrar } = await servidor(folder); ...; await cerrar()
    publishedHeaders(folder) → rules of the _headers file ({path: {header: value}})
    sourceHeaders()           → the ones in herramientas/headers.js (the single source; node herramientas/headers.js --json)
  Talks to neither Cloudflare nor any Supabase.
*/
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileOf, listenOn, serveFile, type ServerInfo } from "./helper_server.mts";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const SITE = path.join(ROOT, "dist", "sitio");

export type Rules = Record<string, Record<string, string>>;

/** Reads a _headers file (Cloudflare Pages format): a line with the path and below it '  Name: value'. */
export function readHeaders(text: string): Rules {
  const rules: Rules = {};
  let current: Record<string, string> | null = null;
  text.split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.trimStart().startsWith("#")) return;
    if (!/^\s/.test(line)) {
      current = rules[line.trim()] ??= {};
      return;
    }
    if (/^\s+! /.test(line)) return; // "! Name" drops the general value, and this rule sets its own below
    const m = /^\s+([A-Za-z0-9-]+):\s*(.*)$/.exec(line);
    if (!current || !m) throw new Error(`_headers line ${n + 1} invalid: ${JSON.stringify(line)}`);
    current[m[1]] = m[2].trim();
  });
  return rules;
}

export function publishedHeaders(folder?: string): Rules {
  return readHeaders(fs.readFileSync(path.join(folder || SITE, "_headers"), "utf8"));
}

export function sourceHeaders(): Rules {
  return JSON.parse(
    execFileSync("node", [path.join(ROOT, "herramientas", "headers.js"), "--json"], { encoding: "utf8" })
  );
}

/** _headers paths: literals and * (splat) as in Cloudflare Pages (no :placeholders, which we don't use). */
export function matches(pattern: string, route: string): boolean {
  const re = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\*/g, ".*");
  return new RegExp("^(?:" + re + ")$").test(route);
}

export async function pagesServer(folder?: string, port = 0): Promise<ServerInfo> {
  const root = folder || SITE;
  const rules = publishedHeaders(root);
  return listenOn((req, res) => {
    const order = req.url || "/";
    const route = order.split("?")[0].split("#")[0];
    const extra: Record<string, string> = {};
    for (const [pattern, header] of Object.entries(rules)) if (matches(pattern, route)) Object.assign(extra, header);
    serveFile(res, fileOf(root, order), extra);
  }, port);
}

if (import.meta.main) {
  const s = await pagesServer(process.argv[2], Number(process.argv[3] || 0));
  console.log(s.url);
}
