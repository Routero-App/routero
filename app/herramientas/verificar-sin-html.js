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
const ROOT = path.join(APP, "..");
const LIST = path.join(__dirname, "html-pendiente.json");

const EXT_HTML = /\.(html?|xhtml|shtml)$/i;
const CODE_EXT = /\.(m?js|cjs|ts|tsx|jsx|mts|cts)$/i;
const OMITTED = /(^|\/)(pruebas|vendor|node_modules)\//;
const MINIFIED = /\.min\.js$/i;
/* An HTML tag, closing tag, comment or doctype inside a string. "a < b" or "x<3" do not match. */
const BRAND = /<\/?[a-z][a-z0-9-]*(?=[\s/>])|<!--|<!doctype/i;
const API_HTML =
  /\.(innerHTML|outerHTML)\b|\binsertAdjacentHTML\b|\bdocument\s*\.\s*write(ln)?\s*\(|\bcreateContextualFragment\b|\bDOMParser\b|\bparseFromString\b/g;

function archivosDeGit() {
  const r = cp.spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error("git ls-files failed: " + r.stderr);
  return r.stdout.split("\0").filter(Boolean);
}

function cargador(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".tsx") return "tsx";
  if (ext === ".jsx") return "jsx";
  if (ext === ".ts" || ext === ".mts" || ext === ".cts") return "ts";
  return "js";
}

/* Code without comments, types or JSX. */
function normalize(esbuild, file, text) {
  const r = esbuild.transformSync(text, {
    loader: cargador(file),
    jsx: "transform",
    jsxFactory: "__h",
    jsxFragment: "__F",
    legalComments: "none",
    charset: "utf8",
    sourcefile: file,
    logLevel: "silent",
  });
  return r.code;
}

/* The literal strings of JavaScript code (without comments) as they are written; regular expressions are skipped.
   Template literals: the static parts of each one, joined. esbuild's output is regular enough for this small scanner. */
function literales(code) {
  const output = [];
  let i = 0;
  let previous = ""; // last significant character, to tell a regex "/" from a division
  const n = code.length;
  function str(end) {
    let s = "";
    i++;
    while (i < n && code[i] !== end) {
      if (code[i] === "\\") {
        s += code[i] + (code[i + 1] || "");
        i += 2;
        continue;
      }
      s += code[i++];
    }
    i++;
    return s;
  }
  function template() {
    let s = "";
    i++;
    while (i < n && code[i] !== "`") {
      if (code[i] === "\\") {
        s += code[i] + (code[i + 1] || "");
        i += 2;
        continue;
      }
      if (code[i] === "$" && code[i + 1] === "{") {
        i += 2;
        let prof = 1;
        const start = i;
        while (i < n && prof > 0) {
          const c = code[i];
          if (c === "'" || c === '"') {
            output.push(str(c));
            continue;
          }
          if (c === "`") {
            output.push(template());
            continue;
          }
          if (c === "{") prof++;
          else if (c === "}") prof--;
          i++;
        }
        if (i <= start) break;
        s += "\u0000";
        continue;
      }
      s += code[i++];
    }
    i++;
    return s;
  }
  function regex() {
    i++;
    let className = false;
    while (i < n) {
      const c = code[i];
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "[") className = true;
      else if (c === "]") className = false;
      else if (c === "/" && !className) break;
      else if (c === "\n") break;
      i++;
    }
    i++;
    while (i < n && /[a-z]/i.test(code[i])) i++;
  }
  while (i < n) {
    const c = code[i];
    if (c === "'" || c === '"') {
      output.push(str(c));
      previous = "a";
      continue;
    }
    if (c === "`") {
      output.push(template());
      previous = "a";
      continue;
    }
    if (c === "/") {
      // esbuild removed the comments; "/" starts a regex after an operator, a bracket or a keyword like return
      const before = code.slice(Math.max(0, i - 8), i);
      if (
        !previous ||
        /[(,=:[!&|?{};+\-*%<>~^]$/.test(previous) ||
        /\b(return|typeof|case|in|of|void|throw)\s*$/.test(before)
      ) {
        regex();
        previous = "a";
        continue;
      }
    }
    if (!/\s/.test(c)) previous = c;
    i++;
  }
  return output;
}

function contarArchivo(esbuild, file) {
  return contarTexto(esbuild, file, fs.readFileSync(path.join(ROOT, file), "utf8"));
}

/* How many HTML-as-text uses a piece of code has; `archivo` only sets the language by its extension. */
function contarTexto(esbuild, file, text) {
  let code;
  try {
    code = normalize(esbuild, file, text);
  } catch (e) {
    throw new Error(
      file + ": esbuild could not read it (" + (e.errors && e.errors[0] ? e.errors[0].text : e.message) + ")"
    );
  }
  const brands = literales(code).filter(function (s) {
    return BRAND.test(s);
  }).length;
  const apis = (code.match(API_HTML) || []).length;
  return brands + apis;
}

/* { archivosHtml: [...], cuentas: { archivo: n } } for the whole repository. */
function medir() {
  let esbuild;
  try {
    esbuild = require("esbuild");
  } catch (e) {
    throw new Error("esbuild is not installed (cd app && npm ci)");
  }
  const files = archivosDeGit();
  const htmlFiles = files.filter(function (f) {
    return EXT_HTML.test(f);
  });
  const accounts = {};
  files
    .filter(function (f) {
      return CODE_EXT.test(f) && !OMITTED.test(f) && !MINIFIED.test(f) && fs.existsSync(path.join(ROOT, f));
    })
    .forEach(function (f) {
      const n = contarArchivo(esbuild, f);
      if (n) accounts[f] = n;
    });
  return { archivosHtml: htmlFiles, cuentas: accounts };
}

function leerLista() {
  const list = JSON.parse(fs.readFileSync(LIST, "utf8"));
  Object.keys(list.archivos).forEach(function (f) {
    const e = list.archivos[f];
    if (!["deuda", "excepcion"].includes(e.tipo) || !(e.cuenta > 0) || !String(e.motivo || "").trim())
      throw new Error(
        "html-pendiente.json: invalid entry for " + f + " (needs tipo deuda|excepcion, cuenta > 0 and motivo)"
      );
  });
  return list;
}

/* The violations, as human-readable lines (empty = the rule holds). */
function verificar() {
  const m = medir();
  const list = leerLista();
  const failures = [];
  m.archivosHtml.forEach(function (f) {
    failures.push(
      f + ": HTML file tracked by git. Write it in TypeScript (a .tsx component) and generate the HTML at build time."
    );
  });
  Object.keys(m.cuentas).forEach(function (f) {
    const e = list.archivos[f];
    if (!e)
      failures.push(
        f +
          ": " +
          m.cuentas[f] +
          " HTML written as text. Use .tsx components (JSX) or DOM calls (createElement, textContent)."
      );
    else if (m.cuentas[f] > e.cuenta)
      failures.push(
        f + ": HTML written as text went UP from " + e.cuenta + " to " + m.cuentas[f] + ". It may only go down."
      );
    else if (m.cuentas[f] < e.cuenta)
      failures.push(
        f +
          ": went down from " +
          e.cuenta +
          " to " +
          m.cuentas[f] +
          " (good). Lower its cuenta in herramientas/html-pendiente.json too."
      );
  });
  Object.keys(list.archivos).forEach(function (f) {
    if (!(f in m.cuentas))
      failures.push(
        f + ": has no HTML as text any more (or is gone). Remove it from herramientas/html-pendiente.json."
      );
  });
  return { fallas: failures, medida: m, lista: list };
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
  OMITIDOS: OMITTED,
};
