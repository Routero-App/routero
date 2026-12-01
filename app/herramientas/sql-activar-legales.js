#!/usr/bin/env node
"use strict";
/* Genera legal/activar-legales.sql: carga en Supabase los documentos legales publicados (texto exacto y huella SHA-256, los mismos que
   muestra la app) y los activa en routero_private.legal_vigencia. Se corre UNA vez por versión, en el SQL Editor del proyecto
   routero-pruebas, como operador.
   Orden seguro (así se hizo con la versión 2026-11-25, el 25 nov 2026): 1) los insert (documentos conocidos por el servidor);
   2) "aceptacionServidor": true en legal/config.json y publicar la app (pide las casillas de Términos y Privacidad);
   3) con esa versión ya en línea, el update de legal_vigencia (el servidor pasa a exigir la aceptación). Al revés, el registro
   fallaría mientras la app publicada no pida las casillas.
   Uso: node herramientas/sql-activar-legales.js */
const fs = require("fs"),
  path = require("path");
const raiz = path.join(__dirname, "..");
const generar = require("./generar-legales.js");

const datos = generar();
const c = datos.config;
if (!c.publicado) {
  console.error("legal/config.json no está publicado: no hay documentos finales que activar.");
  process.exit(1);
}
const TAG = "$routero_legal$";
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const filas = Object.keys(datos.documentos).map(function (k) {
  const d = datos.documentos[k];
  if (d.texto.indexOf(TAG) >= 0) throw new Error("El texto de " + k + " contiene " + TAG);
  return (
    "insert into public.legal_documentos(id,tipo,version,contenido,sha256,borrador) values (" +
    lit(d.id) +
    "," +
    lit(k) +
    "," +
    lit(c.version) +
    "," +
    TAG +
    d.texto +
    TAG +
    "," +
    lit(d.sha256) +
    ",false)\n  on conflict (id) do nothing;"
  );
});
const id = (k) => lit(datos.documentos[k].id);
const sql =
  "-- Generado con node herramientas/sql-activar-legales.js (versión " +
  c.version +
  ", vigente desde " +
  c.fechaVigencia +
  ").\n" +
  "-- Correr una vez en el SQL Editor de Supabase (proyecto routero-pruebas). No editar a mano: las huellas deben coincidir con la app.\n" +
  "begin;\n" +
  filas.join("\n") +
  "\n" +
  "-- Comprobación: la huella guardada debe coincidir con el texto (el trigger también lo valida).\n" +
  "do $$ begin if exists (select 1 from public.legal_documentos where version = " +
  lit(c.version) +
  " and sha256 <> encode(sha256(convert_to(contenido,'UTF8')),'hex')) then raise exception 'huella legal invalida'; end if; end $$;\n" +
  "update routero_private.legal_vigencia set habilitado = true, terminos_id = " +
  id("terminos") +
  ", privacidad_id = " +
  id("privacidad") +
  ", cookies_id = " +
  id("cookies") +
  ", reembolsos_id = " +
  id("reembolsos") +
  " where unico;\n" +
  "commit;\n" +
  "select id, tipo, sha256 from public.legal_documentos where version = " +
  lit(c.version) +
  " order by tipo;\n";
fs.writeFileSync(path.join(raiz, "legal", "activar-legales.sql"), sql);
console.log(
  "✓ legal/activar-legales.sql (" + Object.keys(datos.documentos).length + " documentos, versión " + c.version + ")"
);
