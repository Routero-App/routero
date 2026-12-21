/* The JSON files are the data source; this file lets them be used on file:// and offline too. */
"use strict";
var fs = require("fs"),
  path = require("path"),
  root = path.join(__dirname, "..");
var order = ["bebidas", "abarrotes", "panaderia", "desechables", "generica"];
var data = order.map(function (id) {
  return JSON.parse(fs.readFileSync(path.join(root, "data/plantillas", id + ".json"), "utf8"));
});
fs.writeFileSync(
  path.join(root, "public/js/00-template-data.js"),
  "/* Generado desde data/plantillas/*.json. No editar a mano. */\nvar LP = window.LP = window.LP || {};\nLP.PLANTILLAS = " +
    JSON.stringify(data) +
    ";\n"
);
