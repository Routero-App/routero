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
var rule = require("../herramientas/verificar-sin-html.js");

var ok = 0,
  bad = 0;
function prueba(name, f) {
  try {
    f();
    ok++;
    console.log("✓ " + name);
  } catch (e) {
    bad++;
    console.log("✗ " + name + " → " + e.message);
  }
}
function account(file, code) {
  return rule.contarTexto(esbuild, file, code);
}
function igual(a, b, m) {
  if (a !== b) throw new Error((m || "") + " expected " + b + ", got " + a);
}

prueba("the repository follows the rule", function () {
  var r = rule.verificar();
  if (r.fallas.length) throw new Error(r.fallas.length + " violation(s):\n    " + r.fallas.join("\n    "));
});

prueba("an .html file in git is always a violation (no exceptions)", function () {
  ["a.html", "dir/b.HTM", "c.xhtml", "d.shtml"].forEach(function (f) {
    if (!rule.EXT_HTML.test(f)) throw new Error(f + " not detected");
  });
  if (rule.EXT_HTML.test("pagina.tsx") || rule.EXT_HTML.test("html.ts"))
    throw new Error("false positive on a .ts/.tsx name");
});

prueba("HTML strings, template literals and raw-HTML DOM calls are counted", function () {
  igual(account("a.js", 'var s = "<div class=\\"x\\">hi</div>";'), 1, "string:");
  igual(account("a.js", "var s = '<br>';"), 1, "void tag:");
  igual(account("a.ts", "const s: string = `<li>${x}</li>`;"), 1, "template literal:");
  igual(account("a.js", 'el.innerHTML = "<b>x</b>";'), 2, "innerHTML plus its string:");
  igual(account("a.js", "el.innerHTML = texto;"), 1, "innerHTML even without a tag:");
  igual(
    account("a.js", 'el.insertAdjacentHTML("beforeend", s); document.write(s); el.outerHTML = s;'),
    3,
    "other DOM calls:"
  );
  igual(account("a.js", 'var c = "<!-- note -->"; var d = "<!doctype html>";'), 2, "comment and doctype strings:");
  igual(
    account("a.tsx", 'const x = <style dangerouslySetInnerHTML={{ __html: "<p>x</p>" }} />;'),
    1,
    "markup inside dangerouslySetInnerHTML:"
  );
});

prueba("JSX, comments, regular expressions and plain text are NOT counted", function () {
  igual(account("a.tsx", 'export const A = () => <div className="x"><p>Hi <b>there</b></p><br /></div>;'), 0, "JSX:");
  igual(account("a.js", "// <div>old</div>\n/* <p> */ var x = 1;"), 0, "comments:");
  igual(account("a.js", "var ok = /<script|<style/i.test(pagina) || /<\\/body>/.test(p);"), 0, "regex checks:");
  igual(account("a.js", 'var m = "a < b and x<3";'), 0, "less-than in text:");
  igual(
    account("a.tsx", 'const S = () => <style dangerouslySetInnerHTML={{ __html: "main{margin:0}" }} />;'),
    0,
    "CSS in a style tag:"
  );
});

prueba("test folders and third-party code are outside the code check", function () {
  ["app/pruebas/x.js", "venta/pruebas/y.js", "app/public/js/vendor/z.js"].forEach(function (f) {
    if (!rule.OMITIDOS.test(f)) throw new Error(f + " should be skipped");
  });
  if (rule.OMITIDOS.test("app/public/js/21-pos.js")) throw new Error("app code must be checked");
});

console.log(
  (bad ? "✗ " : "✓ ") +
    "No-HTML rule: " +
    ok +
    " checks green" +
    (bad ? ", " + bad + " failing" : "") +
    " (repository and detector)"
);
process.exit(bad ? 1 : 0);
