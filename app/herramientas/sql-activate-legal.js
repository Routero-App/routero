#!/usr/bin/env node
"use strict";
/* Generates legal/activar-legales.sql: loads the published legal documents into Supabase (exact text and SHA-256 fingerprint, the same ones
   the app shows) and activates them in routero_private.legal_vigencia. It runs ONCE per version, in the SQL Editor of the
   routero-pruebas project, as the operator.
   Safe order (this is how version 2026-11-25 was done, on Nov 25 2026): 1) the inserts (documents known to the server);
   2) "aceptacionServidor": true in legal/config.json and publish the app (it asks for the Terms and Privacy checkboxes);
   3) with that version already live, the legal_vigencia update (the server starts requiring acceptance). The other way round, sign-up
   would fail while the published app does not ask for the checkboxes.
   Usage: node herramientas/sql-activate-legal.js */
const fs = require("fs"),
  path = require("path");
const root = path.join(__dirname, "..");
const generate = require("./generate-legal.js");

const data = generate();
const c = data.config;
if (!c.publicado) {
  console.error("legal/config.json is not published: there are no final documents to activate.");
  process.exit(1);
}
const TAG = "$routero_legal$";
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const rows = Object.keys(data.documentos).map(function (k) {
  const d = data.documentos[k];
  if (d.texto.indexOf(TAG) >= 0) throw new Error("The text of " + k + " contiene " + TAG);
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
const id = (k) => lit(data.documentos[k].id);
const sql =
  "-- Generado con node herramientas/sql-activate-legal.js (versión " +
  c.version +
  ", vigente desde " +
  c.fechaVigencia +
  ").\n" +
  "-- Correr una vez en el SQL Editor de Supabase (proyecto routero-pruebas). No editar a mano: las huellas deben coincidir con la app.\n" +
  "begin;\n" +
  rows.join("\n") +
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
fs.writeFileSync(path.join(root, "legal", "activar-legales.sql"), sql);
console.log(
  "✓ legal/activar-legales.sql (" + Object.keys(data.documentos).length + " documents, version " + c.version + ")"
);
