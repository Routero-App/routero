/* Reads and validates the public content records of venta/contenido/ (features, questions, demos, solutions, guides, announcements).
   Only published records inside their publication window are returned. Builds no markup. */
import fs from "node:fs";
import path from "node:path";
import type { Contenido, Registro, TipoColeccion } from "./tipos.ts";

export const TIPOS: TipoColeccion[] = ["features", "questions", "demos", "solutions", "guides", "announcements"];
const idiomas = ["en", "es"] as const;

type Crudo = Record<string, unknown>;
const esObjeto = (v: unknown): v is Crudo => typeof v === "object" && v !== null;
/** Follows a path of keys through unknown JSON; undefined when any step is missing. */
function leer(v: unknown, ...claves: string[]): unknown {
  let actual = v;
  for (const k of claves) {
    if (!esObjeto(actual)) return undefined;
    actual = actual[k];
  }
  return actual;
}

function comprobarTexto(valor: unknown, donde: string): void {
  if (typeof valor !== "string" || !valor.trim()) throw new Error("Texto requerido: " + donde);
}
function bilingue(valor: unknown, donde: string): void {
  idiomas.forEach((l) => comprobarTexto(leer(valor, l), donde + "." + l));
}

/** Throws unless the record is valid for its collection; returns it (typed) when it is. */
export function validar(r: unknown, tipo: TipoColeccion): Registro {
  if (!esObjeto(r) || typeof r.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.slug))
    throw new Error("Slug inválido en " + tipo);
  const slug = r.slug;
  if (!["draft", "published", "archived"].includes(String(r.status))) throw new Error("Estado inválido: " + slug);
  bilingue(r.title, slug + ".title");
  bilingue(r.summary, slug + ".summary");
  for (const l of idiomas) {
    comprobarTexto(leer(r, "seo", l, "title"), slug + ".seo." + l + ".title");
    comprobarTexto(leer(r, "seo", l, "description"), slug + ".seo." + l + ".description");
  }
  if (r.order !== undefined && !Number.isFinite(r.order)) throw new Error("Orden inválido: " + slug);
  for (const k of ["publishAt", "expiresAt"]) {
    const fecha = r[k];
    if (
      fecha &&
      (typeof fecha !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(fecha) ||
        !Number.isFinite(Date.parse(fecha)) ||
        new Date(fecha).toISOString() !== fecha.replace(/Z$/, ".000Z"))
    )
      throw new Error("Fecha UTC inválida: " + slug + "." + k);
  }
  if (r.publishAt && r.expiresAt && String(r.expiresAt) <= String(r.publishAt))
    throw new Error("La caducidad debe ser posterior: " + slug);
  if (tipo === "features" && !["sales", "delivery", "management"].includes(String(r.group)))
    throw new Error("Grupo inválido: " + slug);
  if (tipo === "demos") {
    bilingue(r.alt, slug + ".alt");
    for (const l of idiomas) {
      const imagen = leer(r, "image", l);
      if (typeof imagen !== "string" || !/^\/img\/[a-z0-9-]+\.(webp|png|svg)$/.test(imagen))
        throw new Error("Imagen local inválida: " + slug);
    }
    if (![r.width, r.height].every((n) => Number.isInteger(n) && (n as number) > 0))
      throw new Error("Dimensiones inválidas: " + slug);
  }
  if (["guides", "solutions"].includes(tipo) && (!Array.isArray(r.steps) || !r.steps.length))
    throw new Error("Faltan secciones: " + slug);
  for (const s of Array.isArray(r.steps) ? r.steps : []) {
    bilingue(leer(s, "title"), slug + ".step.title");
    bilingue(leer(s, "body"), slug + ".step.body");
  }
  // No hay campos privados ni destinatarios de formularios en estas colecciones públicas.
  const permitidas = [
    "slug",
    "status",
    "order",
    "title",
    "summary",
    "seo",
    "group",
    "image",
    "alt",
    "width",
    "height",
    "steps",
    "publishAt",
    "expiresAt",
  ];
  for (const k of Object.keys(r))
    if (!permitidas.includes(k)) throw new Error("Campo no admitido en contenido público: " + slug + "." + k);
  // Every field the components read was checked above: this is the one place the JSON becomes a typed record.
  return r as unknown as Registro;
}

/** The published records of every collection, ordered by `order` and then slug. */
export function leerColecciones(dir: string, ahora: Date = new Date()): Contenido {
  const fecha = ahora.toISOString();
  const resultado: Record<string, Registro[]> = {};
  for (const tipo of TIPOS) {
    const carpeta = path.join(dir, tipo);
    const vistos = new Set<string>();
    resultado[tipo] = fs
      .readdirSync(carpeta)
      .filter((n) => n.endsWith(".json"))
      .sort()
      .map((n) => {
        const r = validar(JSON.parse(fs.readFileSync(path.join(carpeta, n), "utf8")), tipo);
        if (n !== r.slug + ".json" || vistos.has(r.slug)) throw new Error("Nombre o slug duplicado: " + tipo + "/" + n);
        vistos.add(r.slug);
        return r;
      })
      .filter(
        (r) =>
          r.status === "published" && (!r.publishAt || r.publishAt <= fecha) && (!r.expiresAt || r.expiresAt > fecha)
      )
      .sort((a, b) => (a.order || 0) - (b.order || 0) || a.slug.localeCompare(b.slug));
  }
  // validar() guaranteed the extra fields each collection needs (group, image/alt/size, steps).
  return resultado as unknown as Contenido;
}
