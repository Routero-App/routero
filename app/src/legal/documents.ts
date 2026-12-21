/* Legal documents: the typed source of everything the build generates from app/legal.

   Reads legal/config.json and the four legal/*.md files (English and Spanish in the same file), fills in the {{placeholders}},
   computes the SHA-256 of the exact text and parses that text into the blocks (headings, paragraphs, lists) shown by the app and by
   the static pages. The blocks are data, never markup: each consumer draws them with JSX or DOM calls.

   Node only. herramientas/generate-legal.js compiles this file with esbuild and writes public/legal/*.html,
   public/js/09-legal-documents.js and legal/manifest.json; nothing here is sent to the browser.

   The hash identifies the document a user accepted. Anything that changes `texto`, or the order of the fields of LegalDocument
   (the order they are written in 09-legal-documents.js), changes what is published: tests/test_legal_pages.js compares
   the output of this module with the committed files. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The generated documents, in the order of the navigation bar and of every generated file. */
export const TYPES = ["terminos", "privacidad", "cookies", "reembolsos"] as const;
export type LegalType = (typeof TYPES)[number];

/** Page title and link text of each document. Bilingual on purpose: the same page serves both languages. */
export const NAMES: Readonly<Record<LegalType, string>> = {
  terminos: "Términos / Terms",
  privacidad: "Privacidad / Privacy",
  cookies: "Cookies",
  reembolsos: "Reembolsos / Refunds",
};

/** legal/config.json. Only the fields read here are named; all of them are copied as they are into LP.LEGALES.config. */
export interface LegalConfig {
  /** Version of the documents. Part of each document id: terminos-2026-11-30. */
  version: string;
  /** false = draft: the pages carry noindex and the app never accepts a draft. */
  publicado: boolean;
  /** The other fields: values for the {{placeholders}} of the documents and launch decisions (verify-launch.js). */
  [clave: string]: unknown;
}

export interface LegalDocument {
  /** <tipo>-<version> */
  id: string;
  titulo: string;
  /** SHA-256 (hex) of `texto` encoded as UTF-8. */
  sha256: string;
  /** The exact text presented: placeholders filled in, line endings normalized to \n. */
  texto: string;
  /** `texto` parsed into blocks: headings, paragraphs and bullet lists with bold and italic segments. */
  bloques: Block[];
}

/** A run of text inside a block. `**x**` is "negrita", `*x*` is "cursiva"; unmatched asterisks stay in "normal" text. */
export interface Segment {
  texto: string;
  formato: "normal" | "negrita" | "cursiva";
}

/** One line of text as segments. */
export type Line = Segment[];

export type Block =
  | { tipo: "titulo"; nivel: 1 | 2 | 3; linea: Line }
  /** Consecutive source lines: the line breaks are kept, each line is drawn on its own row. */
  | { tipo: "parrafo"; lineas: Line[] }
  /** Consecutive source lines that start with "- ". */
  | { tipo: "lista"; items: Line[] };

export type LegalDocuments = Record<LegalType, LegalDocument>;

/** What LP.LEGALES holds in the app (public/js/09-legal-documents.js). */
export interface LegalData {
  config: LegalConfig;
  documentos: LegalDocuments;
}

const MARCAS = /\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*/g;

/** Splits one line into segments: `**bold**` and `*italic*`. Anything that does not close stays literal text. */
export function toSegments(line: string): Line {
  const output: Segment[] = [];
  let since = 0;
  for (const m of line.matchAll(MARCAS)) {
    if (m.index > since) output.push({ texto: line.slice(since, m.index), formato: "normal" });
    output.push(m[1] !== undefined ? { texto: m[1], formato: "negrita" } : { texto: m[2], formato: "cursiva" });
    since = m.index + m[0].length;
  }
  if (since < line.length) output.push({ texto: line.slice(since), formato: "normal" });
  return output;
}

/** The only Markdown these documents use: #, ## and ### headings; "- " bullet lists; consecutive other lines form one paragraph.
    Blank lines separate blocks. Inline: **bold** and *italic*. */
export function toBlocks(text: string): Block[] {
  const output: Block[] = [];
  let paragraph: Line[] = [];
  let list: Line[] = [];
  const clear = (): void => {
    if (paragraph.length) output.push({ tipo: "parrafo", lineas: paragraph });
    if (list.length) output.push({ tipo: "lista", items: list });
    paragraph = [];
    list = [];
  };
  for (const line of text.split("\n")) {
    const title = /^(#{1,3}) (.*)$/.exec(line);
    if (title) {
      clear();
      output.push({ tipo: "titulo", nivel: title[1].length as 1 | 2 | 3, linea: toSegments(title[2]) });
    } else if (!line.trim()) clear();
    else if (line.startsWith("- ")) {
      if (paragraph.length) clear();
      list.push(toSegments(line.slice(2)));
    } else {
      if (list.length) clear();
      paragraph.push(toSegments(line));
    }
  }
  clear();
  return output;
}

/** `raiz` is the app/ folder. */
export function readConfig(root: string): LegalConfig {
  return JSON.parse(readFileSync(join(root, "legal/config.json"), "utf8")) as LegalConfig;
}

/** Reads one document. A published configuration with an unfinished text is an error: nothing may be generated from it. */
export function readDocument(root: string, type: LegalType, config: LegalConfig): LegalDocument {
  const text = readFileSync(join(root, "legal", type + ".md"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const value = config[key];
      return value ? String(value) : "[PENDIENTE: " + key + "]";
    });
  if (config.publicado && /PENDIENTE|BORRADOR/i.test(text)) throw new Error("Documento sin finalizar: " + type);
  const sha256 = createHash("sha256").update(text, "utf8").digest("hex");
  return { id: type + "-" + config.version, titulo: NAMES[type], sha256, texto: text, bloques: toBlocks(text) };
}

export function readDocuments(root: string, config: LegalConfig): LegalDocuments {
  const docs = {} as LegalDocuments;
  for (const type of TYPES) docs[type] = readDocument(root, type, config);
  return docs;
}

/** One entry of legal/manifest.json. */
export interface ManifestEntry {
  tipo: LegalType;
  id: string;
  sha256: string;
}

export function buildManifest(docs: LegalDocuments): ManifestEntry[] {
  return TYPES.map((type) => ({ tipo: type, id: docs[type].id, sha256: docs[type].sha256 }));
}

/** The source of public/js/09-legal-documents.js: a classic script that sets LP.LEGALES. */
export function legalScript(data: LegalData): string {
  return (
    "/* Generado con node herramientas/generate-legal.js. Editar legal/*.md y config.json. */\n" +
    "var LP = window.LP = window.LP || {};\nLP.LEGALES = " +
    JSON.stringify(data) +
    ";\n"
  );
}
