#!/usr/bin/env node
"use strict";
/* Genera venta/datos/planes.json a partir del esquema consolidado (la fuente de verdad de nombres, precios y límites):
     supabase/migrations/20261125000500_routero_esquema.sql
       - insert into routero_private.planes (...) values ...  -> planes, precios, personas, módulos, días de gracia, visibilidad en la web, puesta en marcha asistida
       - default de suscripciones.fin_prueba                    -> días de prueba
   Precios y límites aprobados por Matías el 25 nov 2026 (definitivo:true). Siguen siendo datos editables del servidor: si cambian, cambie el
   esquema (o una migración nueva) y regenere este JSON.
   Uso: node venta/herramientas/generar-planes.js [--verificar]   (con --verificar falla si el JSON no coincide con el esquema) */
const fs = require("node:fs");
const path = require("node:path");
const root = path.join(__dirname, "..", "..");
const schemaFile = "supabase/migrations/20261125000500_routero_esquema.sql";
const output = path.join(__dirname, "..", "datos", "planes.json");

function leerEsquema() {
  return { archivo: schemaFile, sql: fs.readFileSync(path.join(root, schemaFile), "utf8") };
}
// Filas de "insert into <tabla> (cols) values (...),(...);" como objetos (literales SQL: 'texto' con '' escapado, null, true/false, números)
function filasInsert(sql, table) {
  const start = sql.indexOf("insert into " + table + " (");
  if (start < 0) throw new Error("No hay insert en " + table);
  const m = /^insert into \S+ \(([^)]*)\) values\s*/.exec(sql.slice(start));
  const cols = m[1].split(",").map((c) => c.trim());
  const rows = [];
  let i = start + m[0].length;
  for (;;) {
    if (sql[i] !== "(") throw new Error("Fila inesperada en " + table);
    const v = [];
    i++;
    for (;;) {
      let x;
      if (sql[i] === "'") {
        let j = i + 1,
          t = "";
        for (; ; j++) {
          if (sql[j] === "'") {
            if (sql[j + 1] === "'") {
              t += "'";
              j++;
            } else break;
          } else t += sql[j];
        }
        x = t;
        i = j + 1;
      } else {
        const f = /^[^,)]+/.exec(sql.slice(i))[0];
        i += f.length;
        x = f === "null" ? null : f === "true" ? true : f === "false" ? false : +f;
      }
      v.push(x);
      if (sql[i] === ",") {
        i++;
        continue;
      }
      if (sql[i] === ")") {
        i++;
        break;
      }
      throw new Error("Literal inesperado en " + table);
    }
    const row = {};
    cols.forEach((c, k) => {
      row[c] = v[k];
    });
    rows.push(row);
    if (sql[i] === ",") {
      i++;
      while (/\s/.test(sql[i])) i++;
      continue;
    }
    break;
  }
  return rows;
}

function generate() {
  const schema = leerEsquema();
  const array = (t) =>
    t
      .replace(/^\{|\}$/g, "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const plansSql = filasInsert(schema.sql, "routero_private.planes");
  // Trial length: the schema's default, overridden by the last later migration that changes it ("alter column fin_prueba set default").
  let days = /fin_prueba timestamp with time zone default \(now\(\) \+ '(\d+) days'::interval\)/.exec(schema.sql);
  if (!days) throw new Error("No se encontraron los días de prueba");
  const fonts = [schema.archivo];
  const folder = path.join(root, "supabase", "migrations");
  fs.readdirSync(folder)
    .filter((f) => /^\d+_.*\.sql$/.test(f) && f > path.basename(schemaFile))
    .sort()
    .forEach((f) => {
      const m = /alter column fin_prueba set default \(now\(\) \+ '(\d+) days'::interval\)/i.exec(
        fs.readFileSync(path.join(folder, f), "utf8")
      );
      if (m) {
        days = m;
        fonts.push("supabase/migrations/" + f);
      }
    });
  const plans = plansSql
    .filter((p) => p.visible_en_web && p.activo)
    .map((p) => {
      const extra = /Extra person USD (\d+)\/month/i.exec(p.contacto);
      return {
        id: p.id,
        nombre: p.nombre,
        moneda: "USD",
        mensual_centavos: p.mensual_centavos,
        anual_centavos: p.anual_centavos,
        alta_centavos: p.alta_centavos,
        usuarios: p.usuarios,
        dispositivos: p.dispositivos,
        modulos: array(p.modulos),
        gracia_dias: p.gracia_dias,
        persona_extra_centavos:
          p.persona_extra_centavos != null ? p.persona_extra_centavos : extra ? +extra[1] * 100 : null,
        asistencia_centavos: p.asistencia_centavos,
        soporte_prioritario: /Priority support/i.test(p.contacto),
      };
    });
  if (plans.length !== 3) throw new Error("Se esperaban 3 planes visibles en el esquema y salieron " + plans.length);
  return {
    definitivo: true,
    aviso:
      "Precios y límites vigentes (aprobados el 25 nov 2026). Generado por sitio-venta/herramientas/generar-planes.js desde las migraciones; no editar a mano.",
    fuentes: fonts,
    prueba: { dias: +days[1], plan: "distribucion", tarjeta: false },
    planes: plans,
  };
}

if (require.main === module) {
  const newOne = JSON.stringify(generate(), null, 2) + "\n";
  if (process.argv.includes("--verificar")) {
    const current = fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "";
    if (current !== newOne) {
      console.error(
        "sitio-venta/datos/planes.json no coincide con el esquema: ejecute node sitio-venta/herramientas/generar-planes.js"
      );
      process.exit(1);
    }
    console.log("planes.json al día con el esquema");
  } else {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, newOne);
    console.log("Escrito " + path.relative(root, output));
  }
}
module.exports = generate;
