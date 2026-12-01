"use strict";
const fs = require("node:fs");
const path = require("node:path");
const TIPOS = ["features", "questions", "demos", "solutions", "guides", "announcements"];
const idiomas = ["en", "es"];
function comprobarTexto(valor, donde) {
  if (typeof valor !== "string" || !valor.trim()) throw new Error("Texto requerido: " + donde);
}
function bilingue(valor, donde) {
  idiomas.forEach((l) => comprobarTexto(valor && valor[l], donde + "." + l));
}
function validar(r, tipo) {
  if (!r || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.slug)) throw new Error("Slug inválido en " + tipo);
  if (!["draft", "published", "archived"].includes(r.status)) throw new Error("Estado inválido: " + r.slug);
  bilingue(r.title, r.slug + ".title");
  bilingue(r.summary, r.slug + ".summary");
  for (const l of idiomas) {
    comprobarTexto(r.seo && r.seo[l] && r.seo[l].title, r.slug + ".seo." + l + ".title");
    comprobarTexto(r.seo[l].description, r.slug + ".seo." + l + ".description");
  }
  if (r.order !== undefined && !Number.isFinite(r.order)) throw new Error("Orden inválido: " + r.slug);
  for (const k of ["publishAt", "expiresAt"])
    if (
      r[k] &&
      (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r[k]) ||
        !Number.isFinite(Date.parse(r[k])) ||
        new Date(r[k]).toISOString() !== r[k].replace(/Z$/, ".000Z"))
    )
      throw new Error("Fecha UTC inválida: " + r.slug + "." + k);
  if (r.publishAt && r.expiresAt && r.expiresAt <= r.publishAt)
    throw new Error("La caducidad debe ser posterior: " + r.slug);
  if (tipo === "features" && !["sales", "delivery", "management"].includes(r.group))
    throw new Error("Grupo inválido: " + r.slug);
  if (tipo === "demos") {
    bilingue(r.alt, r.slug + ".alt");
    for (const l of idiomas)
      if (!r.image || !/^\/img\/[a-z0-9-]+\.(webp|png|svg)$/.test(r.image[l]))
        throw new Error("Imagen local inválida: " + r.slug);
    if (![r.width, r.height].every((n) => Number.isInteger(n) && n > 0))
      throw new Error("Dimensiones inválidas: " + r.slug);
  }
  if (["guides", "solutions"].includes(tipo) && (!Array.isArray(r.steps) || !r.steps.length))
    throw new Error("Faltan secciones: " + r.slug);
  for (const s of r.steps || []) {
    bilingue(s.title, r.slug + ".step.title");
    bilingue(s.body, r.slug + ".step.body");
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
    if (!permitidas.includes(k)) throw new Error("Campo no admitido en contenido público: " + r.slug + "." + k);
  return r;
}
function leerColecciones(dir, ahora = new Date()) {
  const fecha = ahora.toISOString();
  const resultado = {};
  for (const tipo of TIPOS) {
    const carpeta = path.join(dir, tipo);
    const vistos = new Set();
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
  return resultado;
}
module.exports = { TIPOS, validar, leerColecciones };
