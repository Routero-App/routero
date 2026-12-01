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
const raiz = path.join(__dirname, "..", "..");
const archivoEsquema = "supabase/migrations/20261125000500_routero_esquema.sql";
const salida = path.join(__dirname, "..", "datos", "planes.json");

function leerEsquema() {
  return { archivo: archivoEsquema, sql: fs.readFileSync(path.join(raiz, archivoEsquema), "utf8") };
}
// Filas de "insert into <tabla> (cols) values (...),(...);" como objetos (literales SQL: 'texto' con '' escapado, null, true/false, números)
function filasInsert(sql, tabla) {
  const ini = sql.indexOf("insert into " + tabla + " (");
  if (ini < 0) throw new Error("No hay insert en " + tabla);
  const m = /^insert into \S+ \(([^)]*)\) values\s*/.exec(sql.slice(ini));
  const cols = m[1].split(",").map((c) => c.trim());
  const filas = [];
  let i = ini + m[0].length;
  for (;;) {
    if (sql[i] !== "(") throw new Error("Fila inesperada en " + tabla);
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
      throw new Error("Literal inesperado en " + tabla);
    }
    const fila = {};
    cols.forEach((c, k) => {
      fila[c] = v[k];
    });
    filas.push(fila);
    if (sql[i] === ",") {
      i++;
      while (/\s/.test(sql[i])) i++;
      continue;
    }
    break;
  }
  return filas;
}

function generar() {
  const esq = leerEsquema();
  const arreglo = (t) =>
    t
      .replace(/^\{|\}$/g, "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const planesSql = filasInsert(esq.sql, "routero_private.planes");
  // Trial length: the schema's default, overridden by the last later migration that changes it ("alter column fin_prueba set default").
  let dias = /fin_prueba timestamp with time zone default \(now\(\) \+ '(\d+) days'::interval\)/.exec(esq.sql);
  if (!dias) throw new Error("No se encontraron los días de prueba");
  const fuentes = [esq.archivo];
  const carpeta = path.join(raiz, "supabase", "migrations");
  fs.readdirSync(carpeta)
    .filter((f) => /^\d+_.*\.sql$/.test(f) && f > path.basename(archivoEsquema))
    .sort()
    .forEach((f) => {
      const m = /alter column fin_prueba set default \(now\(\) \+ '(\d+) days'::interval\)/i.exec(
        fs.readFileSync(path.join(carpeta, f), "utf8")
      );
      if (m) {
        dias = m;
        fuentes.push("supabase/migrations/" + f);
      }
    });
  const planes = planesSql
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
        modulos: arreglo(p.modulos),
        gracia_dias: p.gracia_dias,
        persona_extra_centavos:
          p.persona_extra_centavos != null ? p.persona_extra_centavos : extra ? +extra[1] * 100 : null,
        asistencia_centavos: p.asistencia_centavos,
        soporte_prioritario: /Priority support/i.test(p.contacto),
      };
    });
  if (planes.length !== 3) throw new Error("Se esperaban 3 planes visibles en el esquema y salieron " + planes.length);
  return {
    definitivo: true,
    aviso:
      "Precios y límites vigentes (aprobados el 25 nov 2026). Generado por sitio-venta/herramientas/generar-planes.js desde las migraciones; no editar a mano.",
    fuentes,
    prueba: { dias: +dias[1], plan: "distribucion", tarjeta: false },
    planes,
  };
}

if (require.main === module) {
  const nuevo = JSON.stringify(generar(), null, 2) + "\n";
  if (process.argv.includes("--verificar")) {
    const actual = fs.existsSync(salida) ? fs.readFileSync(salida, "utf8") : "";
    if (actual !== nuevo) {
      console.error(
        "sitio-venta/datos/planes.json no coincide con el esquema: ejecute node sitio-venta/herramientas/generar-planes.js"
      );
      process.exit(1);
    }
    console.log("planes.json al día con el esquema");
  } else {
    fs.mkdirSync(path.dirname(salida), { recursive: true });
    fs.writeFileSync(salida, nuevo);
    console.log("Escrito " + path.relative(raiz, salida));
  }
}
module.exports = generar;
