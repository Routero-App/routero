"use strict";
var fs = require("fs"),
  path = require("path");
var raiz = path.join(__dirname, "..");
function pendientes(c) {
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
  var c = JSON.parse(fs.readFileSync(path.join(raiz, "legal/config.json"), "utf8")),
    r = pendientes(c);
  var inventario = JSON.parse(fs.readFileSync(path.join(raiz, "auditoria/imagenes.json"), "utf8"));
  inventario.imagenes
    .filter(function (i) {
      return i.archivo.indexOf("datos-empresas/") !== 0;
    })
    .forEach(function (i) {
      if (!i.licenciaComercialVerificada || !String(i.pruebaLicencia || "").trim())
        r.push("prueba de derechos: " + i.archivo);
    });
  var archivos = ["terminos", "privacidad", "cookies", "reembolsos"];
  archivos.forEach(function (k) {
    if (/PENDIENTE|BORRADOR|borrador/i.test(fs.readFileSync(path.join(raiz, "public/legal", k + ".html"), "utf8")))
      r.push("finalizar " + k);
  });
  if (r.length) throw new Error("Lanzamiento comercial bloqueado: " + r.join(", "));
}
if (require.main === module) {
  try {
    verificar();
    console.log("✓ Configuración comercial completa (no es certificación jurídica)");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
module.exports = { pendientes: pendientes, verificar: verificar };
