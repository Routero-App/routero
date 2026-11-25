#!/usr/bin/env node
"use strict";
/* Genera sitio-venta/datos/planes.json a partir de las migraciones de planes (la fuente de verdad de nombres, precios y límites):
     supabase/migrations/*planes_membresia*.sql   -> planes, precios, personas, módulos, días de gracia, días de prueba
     supabase/migrations/*vista_facturacion*.sql  -> puesta en marcha asistida (asistencia_centavos) y visibilidad en la web
   Precios y límites aprobados por Matías el 25 nov 2026 (definitivo:true). Siguen siendo datos editables del servidor: si cambian, cambie la
   migración (o una nueva) y regenere este JSON.
   Uso: node sitio-venta/herramientas/generar-planes.js [--verificar]   (con --verificar falla si el JSON no coincide con las migraciones) */
const fs = require("node:fs");
const path = require("node:path");
const raiz = path.join(__dirname, "..", "..");
const dirMig = path.join(raiz, "supabase", "migrations");
const salida = path.join(__dirname, "..", "datos", "planes.json");

function todas(patron) {
  const f = fs.readdirSync(dirMig).filter(n => n.includes(patron)).sort();
  if (!f.length) throw new Error("No hay migración " + patron);
  return f.map(n => ({ archivo: "supabase/migrations/" + n, sql: fs.readFileSync(path.join(dirMig, n), "utf8") }));
}
function leer(patron) { const f = todas(patron); return f[f.length - 1]; }

function generar() {
  const mem = leer("planes_membresia"), vis = leer("vista_facturacion");
  const filas = [];
  const re = /\(\s*'([a-z_]+)'\s*,\s*'([^']+)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+|null)\s*,\s*(null|\d+)\s*,\s*array\[([^\]]*)\]\s*,\s*(\d+)\s*,\s*'([^']*)'\s*,\s*(true|false)\s*\)/g;
  const insert = mem.sql.split(/insert into routero_private\.planes/i)[1] || "";
  let m;
  while ((m = re.exec(insert))) {
    filas.push({
      id: m[1], nombre: m[2], alta_centavos: +m[3], mensual_centavos: +m[4],
      usuarios: m[5] === "null" ? null : +m[5], dispositivos: m[6] === "null" ? null : +m[6],
      modulos: m[7].split(",").map(s => s.trim().replace(/'/g, "")).filter(Boolean), gracia_dias: +m[8], contacto: m[9], activo: m[10] === "true"
    });
  }
  if (filas.length !== 3) throw new Error("Se esperaban 3 planes en la migración y salieron " + filas.length);
  const visibles = (/visible_en_web=true[^;]*where id in \(([^)]*)\)/i.exec(vis.sql) || [])[1];
  const asist = /asistencia_centavos=(\d+)/i.exec(vis.sql);
  if (!visibles || !asist) throw new Error("No se encontró la visibilidad/asistencia en la migración de facturación");
  const ids = visibles.split(",").map(s => s.trim().replace(/'/g, ""));
  // Los días de prueba vienen de la última migración de planes que los fije
  const dias = todas("planes_membresia").map(m => /interval '(\d+) days'/i.exec(m.sql)).filter(Boolean).pop();
  // Anual y persona adicional (columnas desde 20261125000100): update ... set anual_centavos=N, persona_extra_centavos=M where id='x'
  const extras = {};
  const reExtra = /update routero_private\.planes set anual_centavos=(\d+), persona_extra_centavos=(\d+) where id='([a-z_]+)'/gi;
  let x;
  while ((x = reExtra.exec(mem.sql))) extras[x[3]] = { anual: +x[1], extra: +x[2] };
  if (!dias) throw new Error("No se encontraron los días de prueba");
  const planes = filas.filter(p => ids.includes(p.id) && p.activo).map(p => {
    const extra = /Extra person USD (\d+)\/month/i.exec(p.contacto);
    const e = extras[p.id];
    return {
      id: p.id, nombre: p.nombre, moneda: "USD", mensual_centavos: p.mensual_centavos, anual_centavos: e ? e.anual : null, alta_centavos: p.alta_centavos,
      usuarios: p.usuarios, dispositivos: p.dispositivos, modulos: p.modulos, gracia_dias: p.gracia_dias,
      persona_extra_centavos: e ? e.extra : (extra ? +extra[1] * 100 : null), asistencia_centavos: +asist[1],
      soporte_prioritario: /Priority support/i.test(p.contacto)
    };
  });
  return {
    definitivo: true,
    aviso: "Precios y límites vigentes (aprobados el 25 nov 2026). Generado por sitio-venta/herramientas/generar-planes.js desde las migraciones; no editar a mano.",
    fuentes: [mem.archivo, vis.archivo],
    prueba: { dias: +dias[1], plan: "distribucion", tarjeta: false },
    planes
  };
}

if (require.main === module) {
  const nuevo = JSON.stringify(generar(), null, 2) + "\n";
  if (process.argv.includes("--verificar")) {
    const actual = fs.existsSync(salida) ? fs.readFileSync(salida, "utf8") : "";
    if (actual !== nuevo) { console.error("sitio-venta/datos/planes.json no coincide con las migraciones: ejecute node sitio-venta/herramientas/generar-planes.js"); process.exit(1); }
    console.log("planes.json al día con las migraciones");
  } else {
    fs.mkdirSync(path.dirname(salida), { recursive: true });
    fs.writeFileSync(salida, nuevo);
    console.log("Escrito " + path.relative(raiz, salida));
  }
}
module.exports = generar;
