/* Reads and validates the public content records of venta/content/ (features, questions, demos, solutions, guides, announcements).
   Only published records inside their publication window are returned. Builds no markup. */
import fs from "node:fs";
import path from "node:path";
import type { Content, Entry, CollectionType } from "./types.ts";

export const TYPES: CollectionType[] = ["features", "questions", "demos", "solutions", "guides", "announcements"];
const idiomas = ["en", "es"] as const;

type Crudo = Record<string, unknown>;
const esObjeto = (v: unknown): v is Crudo => typeof v === "object" && v !== null;
/** Follows a path of keys through unknown JSON; undefined when any step is missing. */
function readIt(v: unknown, ...keys: string[]): unknown {
  let current = v;
  for (const k of keys) {
    if (!esObjeto(current)) return undefined;
    current = current[k];
  }
  return current;
}

function checkText(value: unknown, where: string): void {
  if (typeof value !== "string" || !value.trim()) throw new Error("Texto requerido: " + where);
}
function bilingue(value: unknown, where: string): void {
  idiomas.forEach((l) => checkText(readIt(value, l), where + "." + l));
}

/** Throws unless the record is valid for its collection; returns it (typed) when it is. */
export function validate(r: unknown, type: CollectionType): Entry {
  if (!esObjeto(r) || typeof r.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.slug))
    throw new Error("Slug inválido en " + type);
  const slug = r.slug;
  if (!["draft", "published", "archived"].includes(String(r.status))) throw new Error("Estado inválido: " + slug);
  bilingue(r.title, slug + ".title");
  bilingue(r.summary, slug + ".summary");
  for (const l of idiomas) {
    checkText(readIt(r, "seo", l, "title"), slug + ".seo." + l + ".title");
    checkText(readIt(r, "seo", l, "description"), slug + ".seo." + l + ".description");
  }
  if (r.order !== undefined && !Number.isFinite(r.order)) throw new Error("Orden inválido: " + slug);
  for (const k of ["publishAt", "expiresAt"]) {
    const date = r[k];
    if (
      date &&
      (typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString() !== date.replace(/Z$/, ".000Z"))
    )
      throw new Error("Fecha UTC inválida: " + slug + "." + k);
  }
  if (r.publishAt && r.expiresAt && String(r.expiresAt) <= String(r.publishAt))
    throw new Error("La caducidad debe ser posterior: " + slug);
  if (type === "features" && !["sales", "delivery", "management"].includes(String(r.group)))
    throw new Error("Grupo inválido: " + slug);
  if (type === "questions" && (r.group !== undefined || r.answer !== undefined)) {
    if (!["money", "route", "start"].includes(String(r.group))) throw new Error("Grupo inválido: " + slug);
    bilingue(r.answer, slug + ".answer");
  }
  if (type === "demos") {
    bilingue(r.alt, slug + ".alt");
    for (const l of idiomas) {
      const image = readIt(r, "image", l);
      if (typeof image !== "string" || !/^\/img\/[a-z0-9-]+\.(webp|png|svg)$/.test(image))
        throw new Error("Imagen local inválida: " + slug);
    }
    if (![r.width, r.height].every((n) => Number.isInteger(n) && (n as number) > 0))
      throw new Error("Dimensiones inválidas: " + slug);
  }
  if (["guides", "solutions"].includes(type) && (!Array.isArray(r.steps) || !r.steps.length))
    throw new Error("Faltan secciones: " + slug);
  for (const s of Array.isArray(r.steps) ? r.steps : []) {
    bilingue(readIt(s, "title"), slug + ".step.title");
    bilingue(readIt(s, "body"), slug + ".step.body");
  }
  if (type === "solutions" && (!Array.isArray(r.slip) || !r.slip.length)) throw new Error("Falta el ejemplo: " + slug);
  for (const s of Array.isArray(r.slip) ? r.slip : []) {
    bilingue(readIt(s, "left"), slug + ".slip.left");
    bilingue(readIt(s, "right"), slug + ".slip.right");
  }
  // There are no private fields or form recipients in these public collections.
  const allowed = [
    "slug",
    "status",
    "order",
    "title",
    "summary",
    "seo",
    "group",
    "answer",
    "image",
    "alt",
    "width",
    "height",
    "steps",
    "slip",
    "publishAt",
    "expiresAt",
  ];
  for (const k of Object.keys(r))
    if (!allowed.includes(k)) throw new Error("Campo no admitido en contenido público: " + slug + "." + k);
  // Every field the components read was checked above: this is the one place the JSON becomes a typed record.
  return r as unknown as Entry;
}

/** The published records of every collection, ordered by `order` and then slug. */
export function readCollections(dir: string, now: Date = new Date()): Content {
  const date = now.toISOString();
  const result: Record<string, Entry[]> = {};
  for (const type of TYPES) {
    const folder = path.join(dir, type);
    const seen = new Set<string>();
    result[type] = fs
      .readdirSync(folder)
      .filter((n) => n.endsWith(".json"))
      .sort()
      .map((n) => {
        const r = validate(JSON.parse(fs.readFileSync(path.join(folder, n), "utf8")), type);
        if (n !== r.slug + ".json" || seen.has(r.slug)) throw new Error("Nombre o slug duplicado: " + type + "/" + n);
        seen.add(r.slug);
        return r;
      })
      .filter(
        (r) => r.status === "published" && (!r.publishAt || r.publishAt <= date) && (!r.expiresAt || r.expiresAt > date)
      )
      .sort((a, b) => (a.order || 0) - (b.order || 0) || a.slug.localeCompare(b.slug));
  }
  // validar() guaranteed the extra fields each collection needs (group, image/alt/size, steps).
  return result as unknown as Content;
}
