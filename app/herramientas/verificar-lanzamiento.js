"use strict";
var fs = require("fs"),
  path = require("path");
var root = path.join(__dirname, "..");
function pendingOnes(c) {
  var r = [];
  ["operador", "correoPrivacidad", "estadoOperador", "fechaVigencia"].forEach(function (k) {
    if (!c[k] || /PENDIENTE/.test(c[k])) r.push(k);
  });
  if (c.correoPrivacidad && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.correoPrivacidad)) r.push("correoPrivacidad válido");
  [
    "publicado",
    "retencionAprobada",
    "reembolsosAprobados",
    "derechosImagenesVerificados",
    "proveedoresVerificados",
    "seguridadRevisada",
  ].forEach(function (k) {
    if (c[k] !== true) r.push(k);
  });
  if (c.analiticaHabilitada || c.publicidadHabilitada) r.push("revisión y gestor de seguimiento opcional");
  if (c.pagosHabilitados) r.push("implementación y validación independiente de cobros/cancelación");
  return r;
}
function verificar() {
  var c = JSON.parse(fs.readFileSync(path.join(root, "legal/config.json"), "utf8")),
    r = pendingOnes(c);
  var inventory = JSON.parse(fs.readFileSync(path.join(root, "auditoria/imagenes.json"), "utf8"));
  inventory.imagenes
    .filter(function (i) {
      return i.archivo.indexOf("datos-empresas/") !== 0;
    })
    .forEach(function (i) {
      if (!i.licenciaComercialVerificada || !String(i.pruebaLicencia || "").trim())
        r.push("prueba de derechos: " + i.archivo);
    });
  var files = ["terminos", "privacidad", "cookies", "reembolsos"];
  // the pages are generated from TypeScript (not in git): check what the generator produces, not a file that may be stale or absent
  var generated = require("./generar-legales.js").calcular().archivos;
  files.forEach(function (k) {
    if (/PENDIENTE|BORRADOR|borrador/i.test(generated["public/legal/" + k + ".html"])) r.push("finalizar " + k);
  });
  if (r.length) throw new Error("Lanzamiento comercial bloqueado: " + r.join(", "));
}
// exported before running: generar-legales.js (used by verificar) requires this module back for pendientes()
module.exports = { pendientes: pendingOnes, verificar: verificar };
if (require.main === module) {
  try {
    verificar();
    console.log("✓ Configuración comercial completa (no es certificación jurídica)");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
