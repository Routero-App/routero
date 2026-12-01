/* Writes a page to a string with react-dom/server: the reference the build compares Next's output with.
   Runs inside `next build` (getStaticProps); build.js cannot load TSX, so it reads the files written here. */
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { Documento } from "./armazon.tsx";
import { completar } from "./envoltura.ts";
import type { Datos, PaginaDef } from "./tipos.ts";

/** The complete page as the site publishes it (before minifying). */
export function renderizarPagina(datos: Datos, pagina: PaginaDef): string {
  return completar(renderToStaticMarkup(<Documento ctx={datos} pagina={pagina} />));
}

/** Folder (inside Next's own, ignored by git) where getStaticProps leaves each page's reference. */
export function carpetaReferencia(raiz: string): string {
  return path.join(raiz, ".next", "referencia");
}

export function escribirReferencia(datos: Datos, pagina: PaginaDef): void {
  const archivo = path.join(
    carpetaReferencia(process.env.VENTA_RAIZ || process.cwd()),
    pagina.url.slice(1) + "index.html"
  );
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, renderizarPagina(datos, pagina));
}
