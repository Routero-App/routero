/* =====================================================================
   pruebas/prueba_sin_html.js — The no-HTML rule (AGENTS.md, rule 9), enforced in CI.
   1. The whole repository passes herramientas/verificar-sin-html.js: no .html file in git, and HTML written as text in code
      only where herramientas/html-pendiente.json lists it, with counts that may only go down.
   2. The detector itself: it catches HTML strings, template literals and raw-HTML DOM calls, and it does NOT count JSX,
      comments or regular expressions that check built output.
   Use: node pruebas/prueba_sin_html.js
   ===================================================================== */
"use strict";
var esbuild = require("esbuild");
var regla = require("../herramientas/verificar-sin-html.js");

var ok = 0,
  mal = 0;
function prueba(nombre, f) {
  try {
    f();
    ok++;
    console.log("✓ " + nombre);
  } catch (e) {
    mal++;
    console.log("✗ " + nombre + " → " + e.message);
  }
}
function cuenta(archivo, codigo) {
  return regla.contarTexto(esbuild, archivo, codigo);
}
function igual(a, b, m) {
  if (a !== b) throw new Error((m || "") + " expected " + b + ", got " + a);
}

prueba("the repository follows the rule", function () {
  var r = regla.verificar();
  if (r.fallas.length) throw new Error(r.fallas.length + " violation(s):\n    " + r.fallas.join("\n    "));
});

prueba("an .html file in git is always a violation (no exceptions)", function () {
  ["a.html", "dir/b.HTM", "c.xhtml", "d.shtml"].forEach(function (f) {
    if (!regla.EXT_HTML.test(f)) throw new Error(f + " not detected");
  });
  if (regla.EXT_HTML.test("pagina.tsx") || regla.EXT_HTML.test("html.ts"))
    throw new Error("false positive on a .ts/.tsx name");
});

prueba("HTML strings, template literals and raw-HTML DOM calls are counted", function () {
  igual(cuenta("a.js", 'var s = "<div class=\\"x\\">hi</div>";'), 1, "string:");
  igual(cuenta("a.js", "var s = '<br>';"), 1, "void tag:");
  igual(cuenta("a.ts", "const s: string = `<li>${x}</li>`;"), 1, "template literal:");
  igual(cuenta("a.js", 'el.innerHTML = "<b>x</b>";'), 2, "innerHTML plus its string:");
  igual(cuenta("a.js", "el.innerHTML = texto;"), 1, "innerHTML even without a tag:");
  igual(
    cuenta("a.js", 'el.insertAdjacentHTML("beforeend", s); document.write(s); el.outerHTML = s;'),
    3,
    "other DOM calls:"
  );
  igual(cuenta("a.js", 'var c = "<!-- note -->"; var d = "<!doctype html>";'), 2, "comment and doctype strings:");
  igual(
    cuenta("a.tsx", 'const x = <style dangerouslySetInnerHTML={{ __html: "<p>x</p>" }} />;'),
    1,
    "markup inside dangerouslySetInnerHTML:"
  );
});

prueba("JSX, comments, regular expressions and plain text are NOT counted", function () {
  igual(cuenta("a.tsx", 'export const A = () => <div className="x"><p>Hi <b>there</b></p><br /></div>;'), 0, "JSX:");
  igual(cuenta("a.js", "// <div>old</div>\n/* <p> */ var x = 1;"), 0, "comments:");
  igual(cuenta("a.js", "var ok = /<script|<style/i.test(pagina) || /<\\/body>/.test(p);"), 0, "regex checks:");
  igual(cuenta("a.js", 'var m = "a < b and x<3";'), 0, "less-than in text:");
  igual(
    cuenta("a.tsx", 'const S = () => <style dangerouslySetInnerHTML={{ __html: "main{margin:0}" }} />;'),
    0,
    "CSS in a style tag:"
  );
});

prueba("test folders and third-party code are outside the code check", function () {
  ["app/pruebas/x.js", "venta/pruebas/y.js", "app/public/js/vendor/z.js"].forEach(function (f) {
    if (!regla.OMITIDOS.test(f)) throw new Error(f + " should be skipped");
  });
  if (regla.OMITIDOS.test("app/public/js/21-pos.js")) throw new Error("app code must be checked");
});

console.log(
  (mal ? "✗ " : "✓ ") +
    "No-HTML rule: " +
    ok +
    " checks green" +
    (mal ? ", " + mal + " failing" : "") +
    " (repository and detector)"
);
process.exit(mal ? 1 : 0);
