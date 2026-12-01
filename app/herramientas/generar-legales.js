#!/usr/bin/env node
"use strict";
// Documentos reproducibles: el hash corresponde al texto exacto presentado, en ambos idiomas.
var fs = require("fs"),
  path = require("path"),
  crypto = require("crypto"),
  raiz = path.join(__dirname, "..");
function esc(v) {
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function html(texto) {
  var salida = [],
    lineas = [];
  function vaciar() {
    if (lineas.length) {
      salida.push("<p>" + lineas.map(esc).join("<br>") + "</p>");
      lineas = [];
    }
  }
  texto.split("\n").forEach(function (l) {
    var m = /^(#{1,3}) (.*)$/.exec(l);
    if (m) {
      vaciar();
      salida.push("<h" + m[1].length + ">" + esc(m[2]) + "</h" + m[1].length + ">");
    } else if (!l.trim()) vaciar();
    else lineas.push(l);
  });
  vaciar();
  return salida.join("\n");
}
function generar() {
  var c = JSON.parse(fs.readFileSync(path.join(raiz, "legal/config.json"), "utf8"));
  if (c.publicado && require("./verificar-lanzamiento.js").pendientes(c).length)
    throw new Error("Faltan decisiones legales para publicar.");
  var docs = {},
    nombres = {
      terminos: "Términos / Terms",
      privacidad: "Privacidad / Privacy",
      cookies: "Cookies",
      reembolsos: "Reembolsos / Refunds",
    };
  Object.keys(nombres).forEach(function (k) {
    var texto = fs
      .readFileSync(path.join(raiz, "legal", k + ".md"), "utf8")
      .replace(/\r\n/g, "\n")
      .replace(/\{\{(\w+)\}\}/g, function (_, clave) {
        return c[clave] || "[PENDIENTE: " + clave + "]";
      });
    var sha = crypto.createHash("sha256").update(texto, "utf8").digest("hex");
    if (c.publicado && /PENDIENTE|BORRADOR/i.test(texto)) throw new Error("Documento sin finalizar: " + k);
    docs[k] = { id: k + "-" + c.version, titulo: nombres[k], sha256: sha, texto: texto, html: html(texto) };
    var pagina =
      '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      (!c.publicado ? '<meta name="robots" content="noindex">' : "") +
      "<title>Routero · " +
      nombres[k] +
      "</title>" +
      "<style>body{max-width:52rem;margin:2rem auto;padding:0 1.2rem;font:18px/1.6 system-ui;color:#142b36;background:#fff}a{color:#065a70}nav{display:flex;gap:1rem;flex-wrap:wrap}h1{line-height:1.2}p{overflow-wrap:anywhere}</style>" +
      '<nav aria-label="Legal"><a href="../index.html">Routero</a>' +
      Object.keys(nombres)
        .map(function (x) {
          return '<a href="' + x + '.html">' + nombres[x] + "</a>";
        })
        .join("") +
      "</nav><main>" +
      docs[k].html +
      "</main><footer><small>Documento " +
      esc(docs[k].id) +
      " · SHA-256 " +
      sha +
      "</small></footer></html>\n";
    fs.writeFileSync(path.join(raiz, "public/legal", k + ".html"), pagina); // served page (public/legal); sources stay in legal/
  });
  var datos = { config: c, documentos: docs };
  fs.writeFileSync(
    path.join(raiz, "public/js/09-legal-documentos.js"),
    "/* Generado con node herramientas/generar-legales.js. Editar legal/*.md y config.json. */\nvar LP = window.LP = window.LP || {};\nLP.LEGALES = " +
      JSON.stringify(datos) +
      ";\n"
  );
  fs.writeFileSync(
    path.join(raiz, "legal/manifest.json"),
    JSON.stringify(
      Object.keys(docs).map(function (k) {
        return { tipo: k, id: docs[k].id, sha256: docs[k].sha256 };
      }),
      null,
      2
    ) + "\n"
  );
  return datos;
}
if (require.main === module) {
  generar();
  console.log("✓ Documentos legales y huellas generados");
}
module.exports = generar;
