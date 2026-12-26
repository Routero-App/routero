/* dom() of js/02-util.js, the one way the app's screens build the page (rule 9), and the icons of js/10-app.js.
   Uso: node tests/test_dom.js */
"use strict";
var assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  DOM = require("./helper_fake_dom");
var page = DOM.documento(DOM.elemento("body")),
  spaces = [];
page.createElementNS = function (ns, tag) {
  spaces.push([tag, ns]);
  return DOM.elemento(tag);
};
var dom = DOM.dom(page);
var n = 0;
function check(name, fn) {
  fn();
  n++;
  console.log("✓ " + name);
}
function markup(tag, attrs) {
  return DOM.marcado(dom.apply(null, arguments));
}

check("a person's text never becomes markup, in the content or in an attribute", function () {
  var el = dom("p", { title: '"><img src=x>' }, "<b>Ana</b>", ["<i>", 5]);
  assert.equal(el.children.length, 0);
  assert.equal(el.textContent, "<b>Ana</b><i>5");
  assert.equal(el.getAttribute("title"), '"><img src=x>');
});
check("null, undefined and false add no content; zero and lists inside lists do", function () {
  assert.equal(
    markup("p", null, null, undefined, false, "", 0, [" a", [dom("b", null, "c"), null]]),
    "<p>0 a<b>c</b></p>"
  );
});
check("null and undefined leave an attribute out; false, zero and the empty text are written", function () {
  assert.equal(
    markup("i", { a: null, b: undefined, "aria-pressed": false, "data-i": 0, value: "" }),
    '<i aria-pressed="false" data-i="0" value></i>'
  );
});
check("on/off attributes appear only when they are on", function () {
  assert.equal(markup("button", { disabled: true, hidden: false }), "<button disabled></button>");
  assert.equal(markup("option", { selected: "" }), "<option></option>");
});
check("dom.fill replaces what was there, and with nothing it empties the element", function () {
  var el = dom("div", null, "old");
  dom.fill(el, ["new ", dom("b", null, 1)]);
  assert.equal(DOM.marcado(el), "<div>new <b>1</b></div>");
  dom.fill(el);
  assert.equal(DOM.marcado(el), "<div></div>");
});
check("a drawing and its tooltip are SVG elements (as HTML ones they would not be drawn)", function () {
  spaces = [];
  dom("svg", null, dom("rect", null, dom("title", null, "Monday")), dom("p"));
  assert.deepEqual(
    spaces.map(function (s) {
      return s[0];
    }),
    ["title", "rect", "svg"]
  );
  assert.equal(spaces[0][1], "http://www.w3.org/2000/svg");
});
check("every IC.name the screens use exists", function () {
  var dir = path.join(__dirname, "../public/js"),
    app = fs.readFileSync(path.join(dir, "10-app.js"), "utf8"),
    table = app.slice(app.indexOf("var ICON_SHAPES = {"), app.indexOf("var IC = {}"));
  fs.readdirSync(dir).forEach(function (f) {
    if (!/\.js$/.test(f)) return;
    Array.from(fs.readFileSync(path.join(dir, f), "utf8").matchAll(/\bIC\.([a-zA-Z]+)\b/g)).forEach(function (m) {
      if (m[1] !== "name") assert.match(table, new RegExp("\\n    " + m[1] + ": \\["), f + " uses IC." + m[1]);
    });
  });
});
console.log(n + " ✓   0 ✗");
