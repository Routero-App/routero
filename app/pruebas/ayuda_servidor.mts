/*
  pruebas/ayuda_servidor.mts — One local server for the browser tests.

    servidorEstatico(carpeta, traducir?) → { srv, url, puerto, cerrar() }
        Serves `carpeta` at http://127.0.0.1:<free port>/ without writing to the output. `url` ends in "/".
        `traducir(ruta)` is optional: when it returns a file path, that file is served instead of the folder's (this is how e2e_fotos.mts
        serves the pilot's private photos, which are in no build).
        When done: await cerrar().

  The system picks the port, so several tests can run at once. To serve the published site with its headers (_headers, CSP) use
  servidor_pages.mts.
*/
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";

/* Same content types as Python's SimpleHTTPRequestHandler for what the app serves. */
const TIPOS: Record<string, string> = {
  ".html": "text/html",
  ".htm": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/vnd.microsoft.icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".pdf": "application/pdf",
  ".xml": "application/xml",
  ".csv": "text/csv",
  ".wasm": "application/wasm",
};

export function tipoDe(f: string): string {
  return TIPOS[path.extname(f).toLowerCase()] || "application/octet-stream";
}

export interface Servidor {
  srv: http.Server;
  url: string;
  puerto: number;
  cerrar(): Promise<void>;
}

/* Resolves a request path to a file inside `carpeta` like SimpleHTTPRequestHandler: a folder serves its index.html; null when nothing fits. */
export function archivoDe(carpeta: string, ruta: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(ruta.split("?")[0].split("#")[0]);
  } catch {
    return null;
  }
  const f = path.join(carpeta, path.normalize("/" + p));
  if (!f.startsWith(path.resolve(carpeta))) return null;
  try {
    const st = fs.statSync(f);
    if (st.isDirectory()) {
      const i = path.join(f, "index.html");
      return fs.existsSync(i) ? i : null;
    }
    return st.isFile() ? f : null;
  } catch {
    return null;
  }
}

/* Starts `manejar` on 127.0.0.1 and a free port (or `puerto`). */
export function escuchar(manejar: http.RequestListener, puerto = 0): Promise<Servidor> {
  const srv = http.createServer(manejar);
  srv.keepAliveTimeout = 1000;
  return new Promise((ok) => {
    srv.listen(puerto, "127.0.0.1", () => {
      const p = (srv.address() as AddressInfo).port;
      ok({
        srv,
        url: "http://127.0.0.1:" + p + "/",
        puerto: p,
        cerrar: () =>
          new Promise<void>((fin) => {
            srv.closeAllConnections();
            srv.close(() => fin());
          }),
      });
    });
  });
}

export function servirArchivo(res: http.ServerResponse, f: string | null, extra: Record<string, string> = {}): void {
  if (!f) {
    res.writeHead(404, { "Content-Type": "text/html", ...extra });
    res.end("404 Not Found");
    return;
  }
  const datos = fs.readFileSync(f);
  res.writeHead(200, { "Content-Type": tipoDe(f), "Content-Length": String(datos.length), ...extra });
  res.end(datos);
}

export function servidorEstatico(carpeta: string, traducir?: (ruta: string) => string | null): Promise<Servidor> {
  return escuchar((req, res) => {
    const ruta = req.url || "/";
    servirArchivo(res, (traducir && traducir(ruta)) || archivoDe(carpeta, ruta));
  });
}
