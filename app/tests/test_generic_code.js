/* =====================================================================
   tests/test_generic_code.js — Guard: nothing generic depends on one company
   Routero is sold to 50+ companies. The generic code (public/js/, public/css/, public/sw.js and the rendered page out/index.html, which comes from src/) can't name La Popular or carry
   business words of a specific company. A company's real data doesn't go in this repository; the tests use an invented company (tests/test-data/).
   Fails if any of the PROHIBIDAS strings appears in a generic file (comments don't count).

   ALLOWLIST (the only things skipped, and why):
     - public/js/00-seed-data.js ........ startup data of the pilot company (the code's seed is neutral)
     - public/js/vendor/ .................... third-party libraries
     - public/js/routero-config.js ... deployment configuration
     - the storage identifiers "lapopular:" / "lapopular-" / indexedDB "lapopular": inherited technical names
       (changing them would lose the data already stored on the devices). The rule no longer sees them because it looks for the
       standalone word "popular" (with word boundaries), and "lapopular" is a single word.
     - public/js/01-store.js, cargarDemo() block: the demo mode's sample assortment looks up products by brand
       name; if it doesn't find them it doesn't load the demo. KNOWN DEBT: move it to company data. Allowed only there.
   Usage: node tests/test_generic_code.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path");
var ROOT = path.join(__dirname, "..");
var rutaIndex = require("./helper_page").rutaIndex;
var FORBIDDEN_LIST = [
  [/\bla\s+popular\b/i, "nombre de la empresa piloto"],
  [/\bpopular\b/i, "nombre de la empresa piloto"],
  [
    /\bcoca[- ]?cola\b|\bpepsi\b|\bjarritos\b|\bdeer park\b|\bred bull\b|\bpoland spring\b|\bsmart ?water\b|\bdomino\b/i,
    "marca de producto de una empresa",
  ],
  [/\bphiladelphia\b|\bfiladelfia\b/i, "ciudad de una empresa"],
];
var PERMITIDOS_POR_ARCHIVO = { "public/js/01-store.js": [/search\("/] }; // only the demo assortment's lines
var SALTAR = [/^public\/js\/00-seed-data\.js$/, /^public\/js\/vendor\//, /^public\/js\/routero-config\.js$/];

function files() {
  var r = [path.relative(ROOT, rutaIndex()), "public/sw.js"]; // the page comes from Next (app/out/index.html)
  ["public/js", "public/css"].forEach(function (d) {
    (function rec(rel) {
      fs.readdirSync(path.join(ROOT, rel)).forEach(function (n) {
        var p = rel + "/" + n;
        if (fs.statSync(path.join(ROOT, p)).isDirectory()) rec(p);
        else if (/\.(js|css|html)$/.test(n)) r.push(p);
      });
    })(d);
  });
  return r.filter(function (f) {
    return !SALTAR.some(function (s) {
      return s.test(f);
    });
  });
}
function sinComentarios(t) {
  return t
    .replace(/\/\*[\s\S]*?\*\//g, function (m) {
      return m.replace(/[^\n]/g, " ");
    })
    .replace(/(^|[\s;{}])\/\/.*$/gm, "$1")
    .replace(/<!--[\s\S]*?-->/g, function (m) {
      return m.replace(/[^\n]/g, " ");
    });
}

var findings = [],
  n = 0;
files().forEach(function (f) {
  n++;
  var lines = sinComentarios(fs.readFileSync(path.join(ROOT, f), "utf8")).split("\n");
  lines.forEach(function (l, i) {
    FORBIDDEN_LIST.forEach(function (p) {
      var m = l.match(p[0]);
      if (!m) return;
      if (
        (PERMITIDOS_POR_ARCHIVO[f] || []).some(function (a) {
          return a.test(l);
        })
      )
        return;
      findings.push(f + ":" + (i + 1) + "  «" + m[0] + "» (" + p[1] + ")");
    });
  });
});
// the rule itself has to work: a forbidden string is detected and a legitimate word isn't
var live =
  FORBIDDEN_LIST.some(function (p) {
    return p[0].test("Bienvenido a La Popular");
  }) &&
  !FORBIDDEN_LIST.some(function (p) {
    return p[0].test("lapopular:pers-cache");
  });
if (findings.length || !live) {
  console.log("✗ Código genérico con datos de una empresa (" + findings.length + ")");
  findings.forEach(function (h) {
    console.log("   → " + h);
  });
  if (!live) console.log("   → la regla no detecta lo que debe");
  process.exit(1);
}
console.log(
  "✓ Ningún archivo genérico (" + n + " revisados) nombra a La Popular ni trae marcas o datos de una empresa"
);
console.log("\n1 ✓, 0 ✗");
