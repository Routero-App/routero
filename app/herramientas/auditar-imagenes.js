"use strict";
var fs = require("fs"),
  path = require("path"),
  crypto = require("crypto"),
  raiz = path.join(__dirname, "..");
var empresas = path.join(raiz, "datos-empresas"),
  origen = {};
if (fs.existsSync(empresas))
  fs.readdirSync(empresas, { withFileTypes: true }).forEach(function (e) {
    var p = path.join(empresas, e.name, "fotos.json");
    if (e.isDirectory() && fs.existsSync(p)) Object.assign(origen, JSON.parse(fs.readFileSync(p, "utf8")).origen || {});
  });
var lista = [];
// Served images (iconos/) live in public/; the inventory keeps their served path ("iconos/…") as the id.
function fisico(rel) {
  return /^iconos(\/|$)/.test(rel) ? path.join(raiz, "public", rel) : path.join(raiz, rel);
}
function recorrer(rel) {
  var dir = fisico(rel);
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    var p = rel + "/" + e.name;
    if (e.isDirectory()) recorrer(p);
    else if (/\.(webp|png|jpe?g|svg)$/i.test(p)) {
      lista.push({
        archivo: p,
        sha256: crypto
          .createHash("sha256")
          .update(fs.readFileSync(fisico(p)))
          .digest("hex"),
        origenDocumentado:
          (origen && origen[p]) ||
          (rel === "iconos" ? "Logo/vector del proyecto; autoría y cesión por verificar" : "sin evidencia"),
        licenciaComercialVerificada: false,
        pruebaLicencia: "",
        usoMarketingAutorizado: false,
      });
    }
  });
}
recorrer("iconos");
recorrer("datos-empresas");
fs.mkdirSync(path.join(raiz, "auditoria"), { recursive: true });
fs.writeFileSync(
  path.join(raiz, "auditoria/imagenes.json"),
  JSON.stringify(
    {
      fecha: "2026-11-19",
      alcance: "Inventario de archivos; el origen no acredita licencia ni marcas.",
      imagenes: lista,
    },
    null,
    2
  ) + "\n"
);
console.log(lista.length + " imágenes inventariadas; ninguna se certifica sin evidencia de derechos.");
