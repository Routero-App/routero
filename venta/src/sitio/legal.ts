/* Parses the legal documents (app/legal/*.md: English + Spanish in one file) into typed blocks for the sales website.
   Only what those documents use is supported: #/##/### headings, "- " lists, paragraphs, **strong** and *emphasis*.
   The result is data (see Bloque in tipos.ts); src/sitio/legal.tsx renders it. Nothing here builds markup. */
import fs from "node:fs";
import path from "node:path";
import type { Bloque, ConfigLegal, DocumentoLegal, Idioma, Inline } from "./tipos.ts";

// Private-use characters that stand in for the markers while the two inline passes run (the passes see them as ordinary text).
const FUERTE_ABRE = "",
  FUERTE_CIERRA = "",
  ENFASIS_ABRE = "",
  ENFASIS_CIERRA = "";

/** Turns **x** and *x* into nested inline nodes, with the same matching rules the documents have always been written for. */
export function inline(text: string): Inline[] {
  const marked = text
    .replace(/\*\*([^*]+)\*\*/g, FUERTE_ABRE + "$1" + FUERTE_CIERRA)
    .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, "$1" + ENFASIS_ABRE + "$2" + ENFASIS_CIERRA);
  // The markers are properly nested (a strong never contains "*", so an emphasis cannot start or end inside one).
  const root: Inline[] = [];
  const stack: Array<{ tipo: "fuerte" | "enfasis"; hijos: Inline[] }> = [];
  let current = root;
  let ran = "";
  const release = () => {
    if (ran) current.push(ran);
    ran = "";
  };
  for (const c of marked) {
    if (c === FUERTE_ABRE || c === ENFASIS_ABRE) {
      release();
      const node = { tipo: c === FUERTE_ABRE ? ("fuerte" as const) : ("enfasis" as const), hijos: [] as Inline[] };
      current.push(node);
      stack.push(node);
      current = node.hijos;
    } else if (c === FUERTE_CIERRA || c === ENFASIS_CIERRA) {
      release();
      stack.pop();
      current = stack.length ? stack[stack.length - 1].hijos : root;
    } else ran += c;
  }
  release();
  return root;
}

/** Merges neighbouring plain texts into one. */
function unirTextos(nodes: Inline[]): Inline[] {
  const joined: Inline[] = [];
  for (const n of nodes) {
    const last = joined[joined.length - 1];
    if (typeof n === "string" && typeof last === "string") joined[joined.length - 1] = last + n;
    else joined.push(n);
  }
  return joined;
}

/** Reads app/legal/<archivo>, fills {{key}} from the legal config ("[PENDIENTE: key]" when missing) and parses both languages. */
export function leerDocumento(root: string, file: string, config: ConfigLegal): DocumentoLegal {
  const raw = fs.readFileSync(path.join(root, "legal", file), "utf8").replace(/\r\n/g, "\n");
  const text = raw.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    config[k] ? String(config[k]) : "[PENDIENTE: " + k + "]"
  );
  const lines = text.split("\n");
  const h1 = /^# (.*)$/.exec(lines[0]);
  if (!h1) throw new Error(file + ": falta el título #");
  const parts = h1[1].split(" / ");
  const sections: Record<Idioma, Bloque[]> = { en: [], es: [] };
  let language: Idioma | null = null;
  let list: string[] | null = null;
  let paragraph: string[] = [];
  const closeParagraph = () => {
    if (paragraph.length) {
      // Lines are joined with one space; adjacent plain texts become one text (one DOM text node, as the old HTML string had).
      const content = unirTextos(paragraph.flatMap((line, i) => (i ? [" ", ...inline(line)] : inline(line))));
      sections[language!].push({ tipo: "parrafo", contenido: content });
      paragraph = [];
    }
  };
  const closeList = () => {
    if (list) {
      sections[language!].push({ tipo: "lista", items: list.map(inline) });
      list = null;
    }
  };
  for (const l of lines.slice(1)) {
    const m2 = /^## (English|Español)\s*$/.exec(l);
    if (m2) {
      if (language) {
        closeParagraph();
        closeList();
      }
      language = m2[1] === "English" ? "en" : "es";
      continue;
    }
    if (!language) continue; // antes de "## English": versión y fecha (se muestran aparte)
    const m3 = /^### (.*)$/.exec(l);
    if (m3) {
      closeParagraph();
      closeList();
      sections[language].push({ tipo: "titulo", contenido: inline(m3[1]) });
      continue;
    }
    const li = /^- (.*)$/.exec(l);
    if (li) {
      closeParagraph();
      (list = list || []).push(li[1]);
      continue;
    }
    if (!l.trim()) {
      closeParagraph();
      closeList();
      continue;
    }
    if (list) closeList();
    paragraph.push(l.trim());
  }
  closeParagraph();
  closeList();
  if (!sections.en.length || !sections.es.length) throw new Error(file + ": faltan las secciones English y Español");
  return {
    titulo: { en: parts[0], es: parts[1] || parts[0] },
    secciones: sections,
    version: config.version || "",
    vigencia: config.fechaVigencia || "",
  };
}
