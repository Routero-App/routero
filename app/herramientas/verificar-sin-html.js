#!/usr/bin/env node
"use strict";
/* Rule "no HTML in the source" (AGENTS.md, rule 9; adopted by Matias on 2026-12-01). Checks every file tracked by git in the whole repository:

     1. No HTML files: any tracked .html / .htm / .xhtml / .shtml fails. No exceptions. HTML only exists as build output
        (dist/, out/, generated pages that are in .gitignore).
     2. No HTML written as text in code (.js .mjs .cjs .ts .tsx .jsx): esbuild first removes comments and types and turns JSX
        into plain function calls, so JSX (the allowed way to write markup) is never counted. What is left and counted, per file:
          - every string or template literal that contains an HTML tag, comment or doctype ("<div", "</p>", "<!--", "<!doctype");
          - every use of the browser's raw-HTML entry points: innerHTML, outerHTML, insertAdjacentHTML, document.write(ln),
            createContextualFragment, DOMParser and parseFromString.
        Regular expressions are not strings: a pattern that only CHECKS built output (/<script/i) is not counted.
        Skipped: test folders (pruebas/: they inspect the built HTML), third-party code (vendor/) and minified files (*.min.js).

   What already existed when the rule was adopted is listed, file by file, in herramientas/html-pendiente.json: either "deuda"
   (to be converted; the count may only go DOWN) or "excepcion" (something React or the DOM cannot do, with the reason). The check
   fails if a file not in that list has any HTML, if a count goes up, or if a count goes down and the list was not lowered to match
   (so the list always tells the truth and nothing can grow back into the freed room).

   Use: node herramientas/verificar-sin-html.js            (from app/; exit 1 on any violation)
        node herramientas/verificar-sin-html.js --contar   (prints the current count of every file, to update the list)
   It runs in CI through pruebas/prueba_sin_html.js. */
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const APP = path.join(__dirname, "..");
const RAIZ = path.join(APP, "..");
const LISTA = path.join(__dirname, "html-pendiente.json");

const EXT_HTML = /\.(html?|xhtml|shtml)$/i;
const EXT_CODIGO = /\.(m?js|cjs|ts|tsx|jsx|mts|cts)$/i;
const OMITIDOS = /(^|\/)(pruebas|vendor|node_modules)\//;
const MINIFICADO = /\.min\.js$/i;
/* An HTML tag, closing tag, comment or doctype inside a string. "a < b" or "x<3" do not match. */
const MARCA = /<\/?[a-z][a-z0-9-]*(?=[\s/>])|<!--|<!doctype/i;
const API_HTML =
  /\.(innerHTML|outerHTML)\b|\binsertAdjacentHTML\b|\bdocument\s*\.\s*write(ln)?\s*\(|\bcreateContextualFragment\b|\bDOMParser\b|\bparseFromString\b/g;

function archivosDeGit() {
  const r = cp.spawnSync("git", ["ls-files", "-z"], { cwd: RAIZ, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error("git ls-files failed: " + r.stderr);
  return r.stdout.split("\0").filter(Boolean);
}

function cargador(archivo) {
  const ext = path.extname(archivo).toLowerCase();
  if (ext === ".tsx") return "tsx";
  if (ext === ".jsx") return "jsx";
  if (ext === ".ts" || ext === ".mts" || ext === ".cts") return "ts";
  return "js";
}

/* Code without comments, types or JSX. */
function normalizar(esbuild, archivo, texto) {
  const r = esbuild.transformSync(texto, {
    loader: cargador(archivo),
    jsx: "transform",
    jsxFactory: "__h",
    jsxFragment: "__F",
    legalComments: "none",
    charset: "utf8",
    sourcefile: archivo,
    logLevel: "silent",
  });
  return r.code;
}

/* The literal strings of JavaScript code (without comments) as they are written; regular expressions are skipped.
   Template literals: the static parts of each one, joined. esbuild's output is regular enough for this small scanner. */
function literales(codigo) {
  const salida = [];
  let i = 0;
  let previo = ""; // last significant character, to tell a regex "/" from a division
  const n = codigo.length;
  function cadena(fin) {
    let s = "";
    i++;
    while (i < n && codigo[i] !== fin) {
      if (codigo[i] === "\\") {
        s += codigo[i] + (codigo[i + 1] || "");
        i += 2;
        continue;
      }
      s += codigo[i++];
    }
    i++;
    return s;
  }
  function plantilla() {
    let s = "";
    i++;
    while (i < n && codigo[i] !== "`") {
      if (codigo[i] === "\\") {
        s += codigo[i] + (codigo[i + 1] || "");
        i += 2;
        continue;
      }
      if (codigo[i] === "$" && codigo[i + 1] === "{") {
        i += 2;
        let prof = 1;
        const ini = i;
        while (i < n && prof > 0) {
          const c = codigo[i];
          if (c === "'" || c === '"') {
            salida.push(cadena(c));
            continue;
          }
          if (c === "`") {
            salida.push(plantilla());
            continue;
          }
          if (c === "{") prof++;
          else if (c === "}") prof--;
          i++;
        }
        if (i <= ini) break;
        s += "\u0000";
        continue;
      }
      s += codigo[i++];
    }
    i++;
    return s;
  }
  function regex() {
    i++;
    let clase = false;
    while (i < n) {
      const c = codigo[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "[") clase = true;
      else if (c === "]") clase = false;
      else if (c === "/" && !clase) break;
      else if (c === "\n") break;
      i++;
    }
    i++;
    while (i < n && /[a-z]/i.test(codigo[i])) i++;
  }
  while (i < n) {
    const c = codigo[i];
    if (c === "'" || c === '"') {
      salida.push(cadena(c));
      previo = "a";
      continue;
    }
    if (c === "`") {
      salida.push(plantilla());
      previo = "a";
      continue;
    }
    if (c === "/") {
      // esbuild removed the comments; "/" starts a regex after an operator, a bracket or a keyword like return
      const antes = codigo.slice(Math.max(0, i - 8), i);
      if (
        !previo ||
        /[(,=:[!&|?{};+\-*%<>~^]$/.test(previo) ||
        /\b(return|typeof|case|in|of|void|throw)\s*$/.test(antes)
      ) {
        regex();
        previo = "a";
        continue;
      }
    }
    if (!/\s/.test(c)) previo = c;
    i++;
  }
  return salida;
}

function contarArchivo(esbuild, archivo) {
  return contarTexto(esbuild, archivo, fs.readFileSync(path.join(RAIZ, archivo), "utf8"));
}

/* How many HTML-as-text uses a piece of code has; `archivo` only sets the language by its extension. */
function contarTexto(esbuild, archivo, texto) {
  let codigo;
  try {
    codigo = normalizar(esbuild, archivo, texto);
  } catch (e) {
    throw new Error(
      archivo + ": esbuild could not read it (" + (e.errors && e.errors[0] ? e.errors[0].text : e.message) + ")"
    );
  }
  const marcas = literales(codigo).filter(function (s) {
    return MARCA.test(s);
  }).length;
  const apis = (codigo.match(API_HTML) || []).length;
  return marcas + apis;
}

/* { archivosHtml: [...], cuentas: { archivo: n } } for the whole repository. */
function medir() {
  let esbuild;
  try {
    esbuild = require("esbuild");
  } catch (e) {
    throw new Error("esbuild is not installed (cd app && npm ci)");
  }
  const archivos = archivosDeGit();
  const archivosHtml = archivos.filter(function (f) {
    return EXT_HTML.test(f);
  });
  const cuentas = {};
  archivos
    .filter(function (f) {
      return EXT_CODIGO.test(f) && !OMITIDOS.test(f) && !MINIFICADO.test(f) && fs.existsSync(path.join(RAIZ, f));
    })
    .forEach(function (f) {
      const n = contarArchivo(esbuild, f);
      if (n) cuentas[f] = n;
    });
  return { archivosHtml: archivosHtml, cuentas: cuentas };
}

function leerLista() {
  const lista = JSON.parse(fs.readFileSync(LISTA, "utf8"));
  Object.keys(lista.archivos).forEach(function (f) {
    const e = lista.archivos[f];
    if (!["deuda", "excepcion"].includes(e.tipo) || !(e.cuenta > 0) || !String(e.motivo || "").trim())
      throw new Error(
        "html-pendiente.json: invalid entry for " + f + " (needs tipo deuda|excepcion, cuenta > 0 and motivo)"
      );
  });
  return lista;
}

/* The violations, as human-readable lines (empty = the rule holds). */
function verificar() {
  const m = medir();
  const lista = leerLista();
  const fallas = [];
  m.archivosHtml.forEach(function (f) {
    fallas.push(
      f + ": HTML file tracked by git. Write it in TypeScript (a .tsx component) and generate the HTML at build time."
    );
  });
  Object.keys(m.cuentas).forEach(function (f) {
    const e = lista.archivos[f];
    if (!e)
      fallas.push(
        f +
          ": " +
          m.cuentas[f] +
          " HTML written as text. Use .tsx components (JSX) or DOM calls (createElement, textContent)."
      );
    else if (m.cuentas[f] > e.cuenta)
      fallas.push(
        f + ": HTML written as text went UP from " + e.cuenta + " to " + m.cuentas[f] + ". It may only go down."
      );
    else if (m.cuentas[f] < e.cuenta)
      fallas.push(
        f +
          ": went down from " +
          e.cuenta +
          " to " +
          m.cuentas[f] +
          " (good). Lower its cuenta in herramientas/html-pendiente.json too."
      );
  });
  Object.keys(lista.archivos).forEach(function (f) {
    if (!(f in m.cuentas))
      fallas.push(f + ": has no HTML as text any more (or is gone). Remove it from herramientas/html-pendiente.json.");
  });
  return { fallas: fallas, medida: m, lista: lista };
}

if (require.main === module) {
  if (process.argv.includes("--contar")) {
    const m = medir();
    console.log(JSON.stringify(m, null, 2));
  } else {
    const r = verificar();
    const total = Object.keys(r.medida.cuentas).reduce(function (a, f) {
      return a + r.medida.cuentas[f];
    }, 0);
    if (r.fallas.length) {
      console.error("✗ No-HTML rule: " + r.fallas.length + " violation(s)\n  " + r.fallas.join("\n  "));
      process.exitCode = 1;
    } else
      console.log(
        "✓ No-HTML rule: 0 .html files in git; HTML as text still to convert or excepted: " +
          total +
          " (may only go down)"
      );
  }
}
module.exports = {
  medir: medir,
  verificar: verificar,
  contarTexto: contarTexto,
  EXT_HTML: EXT_HTML,
  OMITIDOS: OMITIDOS,
};
