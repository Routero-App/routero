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
export function inline(texto: string): Inline[] {
  const marcado = texto
    .replace(/\*\*([^*]+)\*\*/g, FUERTE_ABRE + "$1" + FUERTE_CIERRA)
    .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, "$1" + ENFASIS_ABRE + "$2" + ENFASIS_CIERRA);
  // The markers are properly nested (a strong never contains "*", so an emphasis cannot start or end inside one).
  const raiz: Inline[] = [];
  const pila: Array<{ tipo: "fuerte" | "enfasis"; hijos: Inline[] }> = [];
  let actual = raiz;
  let corrido = "";
  const soltar = () => {
    if (corrido) actual.push(corrido);
    corrido = "";
  };
  for (const c of marcado) {
    if (c === FUERTE_ABRE || c === ENFASIS_ABRE) {
      soltar();
      const nodo = { tipo: c === FUERTE_ABRE ? ("fuerte" as const) : ("enfasis" as const), hijos: [] as Inline[] };
      actual.push(nodo);
      pila.push(nodo);
      actual = nodo.hijos;
    } else if (c === FUERTE_CIERRA || c === ENFASIS_CIERRA) {
      soltar();
      pila.pop();
      actual = pila.length ? pila[pila.length - 1].hijos : raiz;
    } else corrido += c;
  }
  soltar();
  return raiz;
}

/** Merges neighbouring plain texts into one. */
function unirTextos(nodos: Inline[]): Inline[] {
  const unidos: Inline[] = [];
  for (const n of nodos) {
    const ultimo = unidos[unidos.length - 1];
    if (typeof n === "string" && typeof ultimo === "string") unidos[unidos.length - 1] = ultimo + n;
    else unidos.push(n);
  }
  return unidos;
}

/** Reads app/legal/<archivo>, fills {{key}} from the legal config ("[PENDIENTE: key]" when missing) and parses both languages. */
export function leerDocumento(raiz: string, archivo: string, config: ConfigLegal): DocumentoLegal {
  const crudo = fs.readFileSync(path.join(raiz, "legal", archivo), "utf8").replace(/\r\n/g, "\n");
  const texto = crudo.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    config[k] ? String(config[k]) : "[PENDIENTE: " + k + "]"
  );
  const lineas = texto.split("\n");
  const h1 = /^# (.*)$/.exec(lineas[0]);
  if (!h1) throw new Error(archivo + ": falta el título #");
  const partes = h1[1].split(" / ");
  const secciones: Record<Idioma, Bloque[]> = { en: [], es: [] };
  let idioma: Idioma | null = null;
  let lista: string[] | null = null;
  let parrafo: string[] = [];
  const cerrarParrafo = () => {
    if (parrafo.length) {
      // Lines are joined with one space; adjacent plain texts become one text (one DOM text node, as the old HTML string had).
      const contenido = unirTextos(parrafo.flatMap((linea, i) => (i ? [" ", ...inline(linea)] : inline(linea))));
      secciones[idioma!].push({ tipo: "parrafo", contenido });
      parrafo = [];
    }
  };
  const cerrarLista = () => {
    if (lista) {
      secciones[idioma!].push({ tipo: "lista", items: lista.map(inline) });
      lista = null;
    }
  };
  for (const l of lineas.slice(1)) {
    const m2 = /^## (English|Español)\s*$/.exec(l);
    if (m2) {
      if (idioma) {
        cerrarParrafo();
        cerrarLista();
      }
      idioma = m2[1] === "English" ? "en" : "es";
      continue;
    }
    if (!idioma) continue; // antes de "## English": versión y fecha (se muestran aparte)
    const m3 = /^### (.*)$/.exec(l);
    if (m3) {
      cerrarParrafo();
      cerrarLista();
      secciones[idioma].push({ tipo: "titulo", contenido: inline(m3[1]) });
      continue;
    }
    const li = /^- (.*)$/.exec(l);
    if (li) {
      cerrarParrafo();
      (lista = lista || []).push(li[1]);
      continue;
    }
    if (!l.trim()) {
      cerrarParrafo();
      cerrarLista();
      continue;
    }
    if (lista) cerrarLista();
    parrafo.push(l.trim());
  }
  cerrarParrafo();
  cerrarLista();
  if (!secciones.en.length || !secciones.es.length)
    throw new Error(archivo + ": faltan las secciones English y Español");
  return {
    titulo: { en: partes[0], es: partes[1] || partes[0] },
    secciones,
    version: config.version || "",
    vigencia: config.fechaVigencia || "",
  };
}
