/* Legal documents: the typed source of everything the build generates from app/legal.

   Reads legal/config.json and the four legal/*.md files (English and Spanish in the same file), fills in the {{placeholders}},
   computes the SHA-256 of the exact text and parses that text into the blocks (headings, paragraphs, lists) shown by the app and by
   the static pages. The blocks are data, never markup: each consumer draws them with JSX or DOM calls.

   Node only. herramientas/generar-legales.js compiles this file with esbuild and writes public/legal/*.html,
   public/js/09-legal-documentos.js and legal/manifest.json; nothing here is sent to the browser.

   The hash identifies the document a user accepted. Anything that changes `texto`, or the order of the fields of DocumentoLegal
   (the order they are written in 09-legal-documentos.js), changes what is published: pruebas/prueba_legal_paginas.js compares
   the output of this module with the committed files. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The generated documents, in the order of the navigation bar and of every generated file. */
export const TIPOS = ["terminos", "privacidad", "cookies", "reembolsos"] as const;
export type TipoLegal = (typeof TIPOS)[number];

/** Page title and link text of each document. Bilingual on purpose: the same page serves both languages. */
export const NOMBRES: Readonly<Record<TipoLegal, string>> = {
  terminos: "Términos / Terms",
  privacidad: "Privacidad / Privacy",
  cookies: "Cookies",
  reembolsos: "Reembolsos / Refunds",
};

/** legal/config.json. Only the fields read here are named; all of them are copied as they are into LP.LEGALES.config. */
export interface ConfigLegal {
  /** Version of the documents. Part of each document id: terminos-2026-11-30. */
  version: string;
  /** false = draft: the pages carry noindex and the app never accepts a draft. */
  publicado: boolean;
  /** The other fields: values for the {{placeholders}} of the documents and launch decisions (verificar-lanzamiento.js). */
  [clave: string]: unknown;
}

export interface DocumentoLegal {
  /** <tipo>-<version> */
  id: string;
  titulo: string;
  /** SHA-256 (hex) of `texto` encoded as UTF-8. */
  sha256: string;
  /** The exact text presented: placeholders filled in, line endings normalized to \n. */
  texto: string;
  /** `texto` parsed into blocks: headings, paragraphs and bullet lists with bold and italic segments. */
  bloques: Bloque[];
}

/** A run of text inside a block. `**x**` is "negrita", `*x*` is "cursiva"; unmatched asterisks stay in "normal" text. */
export interface Segmento {
  texto: string;
  formato: "normal" | "negrita" | "cursiva";
}

/** One line of text as segments. */
export type Linea = Segmento[];

export type Bloque =
  | { tipo: "titulo"; nivel: 1 | 2 | 3; linea: Linea }
  /** Consecutive source lines: the line breaks are kept, each line is drawn on its own row. */
  | { tipo: "parrafo"; lineas: Linea[] }
  /** Consecutive source lines that start with "- ". */
  | { tipo: "lista"; items: Linea[] };

export type DocumentosLegales = Record<TipoLegal, DocumentoLegal>;

/** What LP.LEGALES holds in the app (public/js/09-legal-documentos.js). */
export interface DatosLegales {
  config: ConfigLegal;
  documentos: DocumentosLegales;
}

const MARCAS = /\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*/g;

/** Splits one line into segments: `**bold**` and `*italic*`. Anything that does not close stays literal text. */
export function segmentos(linea: string): Linea {
  const salida: Segmento[] = [];
  let desde = 0;
  for (const m of linea.matchAll(MARCAS)) {
    if (m.index > desde) salida.push({ texto: linea.slice(desde, m.index), formato: "normal" });
    salida.push(m[1] !== undefined ? { texto: m[1], formato: "negrita" } : { texto: m[2], formato: "cursiva" });
    desde = m.index + m[0].length;
  }
  if (desde < linea.length) salida.push({ texto: linea.slice(desde), formato: "normal" });
  return salida;
}

/** The only Markdown these documents use: #, ## and ### headings; "- " bullet lists; consecutive other lines form one paragraph.
    Blank lines separate blocks. Inline: **bold** and *italic*. */
export function bloques(texto: string): Bloque[] {
  const salida: Bloque[] = [];
  let parrafo: Linea[] = [];
  let lista: Linea[] = [];
  const vaciar = (): void => {
    if (parrafo.length) salida.push({ tipo: "parrafo", lineas: parrafo });
    if (lista.length) salida.push({ tipo: "lista", items: lista });
    parrafo = [];
    lista = [];
  };
  for (const linea of texto.split("\n")) {
    const titulo = /^(#{1,3}) (.*)$/.exec(linea);
    if (titulo) {
      vaciar();
      salida.push({ tipo: "titulo", nivel: titulo[1].length as 1 | 2 | 3, linea: segmentos(titulo[2]) });
    } else if (!linea.trim()) vaciar();
    else if (linea.startsWith("- ")) {
      if (parrafo.length) vaciar();
      lista.push(segmentos(linea.slice(2)));
    } else {
      if (lista.length) vaciar();
      parrafo.push(segmentos(linea));
    }
  }
  vaciar();
  return salida;
}

/** `raiz` is the app/ folder. */
export function leerConfig(raiz: string): ConfigLegal {
  return JSON.parse(readFileSync(join(raiz, "legal/config.json"), "utf8")) as ConfigLegal;
}

/** Reads one document. A published configuration with an unfinished text is an error: nothing may be generated from it. */
export function leerDocumento(raiz: string, tipo: TipoLegal, config: ConfigLegal): DocumentoLegal {
  const texto = readFileSync(join(raiz, "legal", tipo + ".md"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\{\{(\w+)\}\}/g, (_, clave: string) => {
      const valor = config[clave];
      return valor ? String(valor) : "[PENDIENTE: " + clave + "]";
    });
  if (config.publicado && /PENDIENTE|BORRADOR/i.test(texto)) throw new Error("Documento sin finalizar: " + tipo);
  const sha256 = createHash("sha256").update(texto, "utf8").digest("hex");
  return { id: tipo + "-" + config.version, titulo: NOMBRES[tipo], sha256, texto, bloques: bloques(texto) };
}

export function leerDocumentos(raiz: string, config: ConfigLegal): DocumentosLegales {
  const documentos = {} as DocumentosLegales;
  for (const tipo of TIPOS) documentos[tipo] = leerDocumento(raiz, tipo, config);
  return documentos;
}

/** One entry of legal/manifest.json. */
export interface EntradaManifiesto {
  tipo: TipoLegal;
  id: string;
  sha256: string;
}

export function manifiesto(documentos: DocumentosLegales): EntradaManifiesto[] {
  return TIPOS.map((tipo) => ({ tipo, id: documentos[tipo].id, sha256: documentos[tipo].sha256 }));
}

/** The source of public/js/09-legal-documentos.js: a classic script that sets LP.LEGALES. */
export function scriptLegales(datos: DatosLegales): string {
  return (
    "/* Generado con node herramientas/generar-legales.js. Editar legal/*.md y config.json. */\n" +
    "var LP = window.LP = window.LP || {};\nLP.LEGALES = " +
    JSON.stringify(datos) +
    ";\n"
  );
}
