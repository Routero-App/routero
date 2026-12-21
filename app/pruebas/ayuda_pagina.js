/* La página de la app (el antiguo app/index.html) ahora la genera Next.js (src/pages/_document.tsx). Las pruebas que miran su
   marcado o la abren en el navegador usan el resultado renderizado: app/out/index.html (la exportación estática de Next, sin
   minificar, con copia de todo lo de public/). rutaIndex() la vuelve a generar con `node herramientas/render-next.js` (cwd app/)
   si falta o si algo de src/ o public/ es más nuevo; leerIndex() devuelve su texto. Equivalente en TypeScript: ayuda_pagina.mts. */
var fs = require("fs"),
  path = require("path"),
  cp = require("child_process");
var APP = path.join(__dirname, "..");
var OUT = path.join(APP, "out");

function newest(dir, t) {
  var list;
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return false;
  }
  for (var i = 0; i < list.length; i++) {
    var p = path.join(dir, list[i].name);
    if (list[i].isDirectory()) {
      if (newest(p, t)) return true;
    } else if (fs.statSync(p).mtimeMs > t) return true;
  }
  return false;
}

function rutaIndex() {
  var f = path.join(OUT, "index.html"),
    t = fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0;
  if (!t || newest(path.join(APP, "src"), t) || newest(path.join(APP, "public"), t)) {
    cp.execFileSync(process.execPath, [path.join("herramientas", "render-next.js")], { cwd: APP, stdio: "inherit" });
  }
  return f;
}
function leerIndex() {
  return fs.readFileSync(rutaIndex(), "utf8");
}

module.exports = { APP: APP, OUT: OUT, PUB: path.join(APP, "public"), rutaIndex: rutaIndex, leerIndex: leerIndex };
