/* Writes a page to a string with react-dom/server: the reference the build compares Next's output with.
   Runs inside `next build` (getStaticProps); build.js cannot load TSX, so it reads the files written here. */
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteFrame } from "./frame.tsx";
import { fillWrapper } from "./wrapper.ts";
import type { Data, PageDef } from "./types.ts";

/** The complete page as the site publishes it (before minifying). */
export function renderPage(data: Data, page: PageDef): string {
  return fillWrapper(renderToStaticMarkup(<SiteFrame ctx={data} pagina={page} />));
}

/** Folder (inside Next's own, ignored by git) where getStaticProps leaves each page's reference. */
export function referenceFolder(root: string): string {
  return path.join(root, ".next", "referencia");
}

export function writeReference(data: Data, page: PageDef): void {
  const file = path.join(referenceFolder(process.env.VENTA_RAIZ || process.cwd()), page.url.slice(1) + "index.html");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, renderPage(data, page));
}
