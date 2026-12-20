"use strict";
/* Double-tap zoom (iPad): two quick taps on a button must not zoom the app or the sales site. Both pages set
   `touch-action: manipulation` on html (iOS Safari 9.3+, so old iPads too), and neither viewport blocks pinch-to-zoom. */
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
var REPO = path.join(__dirname, "..", "..");
function leer(rel) {
  return fs.readFileSync(path.join(REPO, rel), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
}
function reglaHtml(css) {
  var m = css.match(/(^|\})\s*html\s*\{([^}]*)\}/m);
  return m ? m[2] : "";
}
["app/public/css/app.css", "venta/public/css/sitio.css"].forEach(function (rel) {
  assert.match(reglaHtml(leer(rel)), /touch-action:\s*manipulation/, rel + ": html { touch-action: manipulation }");
});
["app/src/pages/_app.tsx", "venta/src/sitio/armazon.tsx"].forEach(function (rel) {
  var meta = leer(rel).match(/name="viewport"\s+content="([^"]*)"/);
  assert.ok(meta, rel + ": viewport meta");
  assert.doesNotMatch(
    meta[1],
    /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/,
    rel + ": pinch-to-zoom stays allowed"
  );
});
console.log("✓ double tap does not zoom (app + sales site), pinch-to-zoom allowed");
