"use strict";
var fs = require("fs"),
  path = require("path"),
  cp = require("child_process");
if (!process.env.PLANTILLAS_PGURL) {
  console.log("Plantillas SQL: se ejecuta desde supabase/pruebas/sql.sh");
  process.exit(0);
}
var dir = path.join(__dirname, "../datos/plantillas"),
  sql = "begin;\n";
fs.readdirSync(dir)
  .filter(function (n) {
    return /\.json$/.test(n);
  })
  .forEach(function (n) {
    var p = JSON.parse(fs.readFileSync(path.join(dir, n), "utf8"));
    sql +=
      "select routero_private.validar_personalizacion('" +
      JSON.stringify(p.personalizacion).replace(/'/g, "''") +
      "'::jsonb);\n";
  });
sql +=
  "do $$ begin begin perform routero_private.validar_personalizacion('{\"plantilla\":\"invalida\"}'); raise exception 'Aceptó plantilla inválida'; exception when invalid_parameter_value then null; end; end $$;\nrollback;";
var r = cp.spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", process.env.PLANTILLAS_PGURL], {
  input: sql,
  encoding: "utf8",
});
if (r.status !== 0) {
  console.error(r.stdout, r.stderr, r.error || "");
  process.exit(1);
}
console.log("✓ Las cinco plantillas pasan el validador SQL real; rechaza una desconocida");
