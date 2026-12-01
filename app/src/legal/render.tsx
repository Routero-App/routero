/* Legal documents: the static page of each document (public/legal/<tipo>.html).

   The page is plain HTML with no scripts. Its body (navigation, text and footer) is a React component rendered to static markup
   when the app is built; React never reaches the browser.

   The bytes before the body are written by hand: these pages have always been published with a lowercase doctype and without
   <head> and <body> tags, and React cannot write a document like that. They are kept byte for byte so that the published files
   do not change (pruebas/prueba_legal_paginas.js compares them with the committed pages). */
import { renderToStaticMarkup } from "react-dom/server";
import { esc, NOMBRES, TIPOS, type DocumentoLegal } from "./documentos";

const ESTILO =
  "body{max-width:52rem;margin:2rem auto;padding:0 1.2rem;font:18px/1.6 system-ui;color:#142b36;background:#fff}" +
  "a{color:#065a70}nav{display:flex;gap:1rem;flex-wrap:wrap}h1{line-height:1.2}p{overflow-wrap:anywhere}";

/** Navigation between the documents, the text and the footer with the id and the hash of the document shown. */
export function CuerpoLegal({ doc }: { doc: DocumentoLegal }) {
  return (
    <>
      <nav aria-label="Legal">
        <a href="../index.html">Routero</a>
        {TIPOS.map((tipo) => (
          <a key={tipo} href={tipo + ".html"}>
            {NOMBRES[tipo]}
          </a>
        ))}
      </nav>
      {/* doc.html comes from html() in documentos.ts, which escapes every line of the source text */}
      <main dangerouslySetInnerHTML={{ __html: doc.html }} />
      <footer>
        <small>{"Documento " + doc.id + " · SHA-256 " + doc.sha256}</small>
      </footer>
    </>
  );
}

/** The complete page. A draft (`publicado` false) asks search engines not to index it. */
export function paginaLegal(doc: DocumentoLegal, publicado: boolean): string {
  return (
    '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    (publicado ? "" : '<meta name="robots" content="noindex">') +
    "<title>Routero · " +
    esc(doc.titulo) +
    "</title><style>" +
    ESTILO +
    "</style>" +
    renderToStaticMarkup(<CuerpoLegal doc={doc} />) +
    "</html>\n"
  );
}
