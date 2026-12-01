/* Los JSON son la fuente de datos; este archivo permite usarlos también en file:// y sin conexión. */
"use strict";
var fs = require("fs"),
  path = require("path"),
  raiz = path.join(__dirname, "..");
var orden = ["bebidas", "abarrotes", "panaderia", "desechables", "generica"];
var datos = orden.map(function (id) {
  return JSON.parse(fs.readFileSync(path.join(raiz, "datos/plantillas", id + ".json"), "utf8"));
});
fs.writeFileSync(
  path.join(raiz, "public/js/00-plantillas-datos.js"),
  "/* Generado desde datos/plantillas/*.json. No editar a mano. */\nvar LP = window.LP = window.LP || {};\nLP.PLANTILLAS = " +
    JSON.stringify(datos) +
    ";\n"
);
