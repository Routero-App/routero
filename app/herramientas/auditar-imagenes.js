"use strict";
var fs = require("fs"),
  path = require("path"),
  crypto = require("crypto"),
  root = path.join(__dirname, "..");
var companies = path.join(root, "datos-empresas"),
  origin = {};
if (fs.existsSync(companies))
  fs.readdirSync(companies, { withFileTypes: true }).forEach(function (e) {
    var p = path.join(companies, e.name, "fotos.json");
    if (e.isDirectory() && fs.existsSync(p)) Object.assign(origin, JSON.parse(fs.readFileSync(p, "utf8")).origen || {});
  });
var list = [];
// Served images (iconos/) live in public/; the inventory keeps their served path ("iconos/…") as the id.
function fisico(rel) {
  return /^iconos(\/|$)/.test(rel) ? path.join(root, "public", rel) : path.join(root, rel);
}
function walk(rel) {
  var dir = fisico(rel);
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    var p = rel + "/" + e.name;
    if (e.isDirectory()) walk(p);
    else if (/\.(webp|png|jpe?g|svg)$/i.test(p)) {
      list.push({
        archivo: p,
        sha256: crypto
          .createHash("sha256")
          .update(fs.readFileSync(fisico(p)))
          .digest("hex"),
        origenDocumentado:
          (origin && origin[p]) ||
          (rel === "iconos" ? "Logo/vector del proyecto; autoría y cesión por verificar" : "sin evidencia"),
        licenciaComercialVerificada: false,
        pruebaLicencia: "",
        usoMarketingAutorizado: false,
      });
    }
  });
}
walk("iconos");
walk("datos-empresas");
fs.mkdirSync(path.join(root, "auditoria"), { recursive: true });
fs.writeFileSync(
  path.join(root, "auditoria/imagenes.json"),
  JSON.stringify(
    {
      fecha: "2026-11-19",
      alcance: "Inventario de archivos; el origen no acredita licencia ni marcas.",
      imagenes: list,
    },
    null,
    2
  ) + "\n"
);
console.log(list.length + " imágenes inventariadas; ninguna se certifica sin evidencia de derechos.");
