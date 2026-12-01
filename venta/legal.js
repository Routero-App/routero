"use strict";
/* Convierte los documentos de legal/*.md (inglés + español en un mismo archivo) en HTML para la web de venta.
   Solo lo que usan esos documentos: títulos #/##/###, listas con "- ", párrafos, **negrita** y *cursiva*. Todo se escapa. */
const fs = require("node:fs");
const path = require("node:path");

const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function inline(t) {
  return esc(t)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, "$1<em>$2</em>");
}

/* Devuelve { titulo: {en, es}, secciones: {en: html, es: html}, version, vigencia, sinFinalizar } */
function leerDocumento(raiz, archivo, config) {
  const crudo = fs.readFileSync(path.join(raiz, "legal", archivo), "utf8").replace(/\r\n/g, "\n");
  const texto = crudo.replace(/\{\{(\w+)\}\}/g, (_, k) => (config[k] ? String(config[k]) : "[PENDIENTE: " + k + "]"));
  const lineas = texto.split("\n");
  const h1 = /^# (.*)$/.exec(lineas[0]);
  if (!h1) throw new Error(archivo + ": falta el título #");
  const partes = h1[1].split(" / ");
  const secciones = { en: [], es: [] };
  let idioma = null,
    lista = null,
    parrafo = [];
  const out = () => secciones[idioma];
  const cerrarParrafo = () => {
    if (parrafo.length) {
      out().push("<p>" + parrafo.map(inline).join(" ") + "</p>");
      parrafo = [];
    }
  };
  const cerrarLista = () => {
    if (lista) {
      out().push("<ul>" + lista.map((li) => "<li>" + inline(li) + "</li>").join("") + "</ul>");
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
      out().push("<h2>" + inline(m3[1]) + "</h2>");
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
    if (lista) {
      cerrarLista();
    }
    parrafo.push(l.trim());
  }
  cerrarParrafo();
  cerrarLista();
  if (!secciones.en.length || !secciones.es.length)
    throw new Error(archivo + ": faltan las secciones English y Español");
  const sinFinalizar = /\[PENDIENTE/i.test(texto);
  return {
    titulo: { en: partes[0], es: partes[1] || partes[0] },
    secciones: { en: secciones.en.join("\n"), es: secciones.es.join("\n") },
    version: config.version || "",
    vigencia: config.fechaVigencia || "",
    sinFinalizar,
  };
}

module.exports = { leerDocumento, esc, inline };
