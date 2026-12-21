#!/usr/bin/env node
"use strict";
/* Weekly trial summary (READ-ONLY): accounts, companies, plan state, trial end and first activity, from Routero's own database.
   The query is herramientas/resumen-pruebas.sql (one row, one jsonb column). This script runs it and prints a short report.

   Two ways to feed it (see herramientas/LEEME.md):
     ROUTERO_RESUMEN_PGURL=postgres://… node herramientas/resumen-pruebas.js [--produccion] [--json]
        runs the query with psql in a READ ONLY transaction (default_transaction_read_only=on as well).
        The production project (ref below) is refused unless --produccion is passed: production is read only and on request.
     node herramientas/resumen-pruebas.js --entrada resultado.json [--json]
        formats a result that was obtained elsewhere (for example the Supabase MCP execute_sql answer of the same .sql file),
        either the bare jsonb object or the array of rows [{ "resumen": {…} }].

   It fails loudly: missing URL, psql error, an answer that is not the expected shape, or an unknown field → exit code 1 with what
   was expected and what came back. It never writes anything and never stores the result. */
const cp = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path");

const SQL = path.join(__dirname, "resumen-pruebas.sql");
const PRODUCTION_REF = "nmecjumlqrandgsraisx"; // routero-produccion (public: it is in the app's CSP)
const TOTALS = [
  ["cuentas", "Accounts (not operators)"],
  ["cuentas_nuevas_semana", "  new in the last 7 days"],
  ["cuentas_sin_empresa", "  signed up but no company yet"],
  ["empresas", "Companies"],
  ["empresas_nuevas_semana", "  created in the last 7 days"],
  ["en_prueba", "  on the free trial"],
  ["prueba_termina_esta_semana", "  trial ends in the next 7 days"],
  ["prueba_negada", "  trial denied (account or network)"],
  ["con_venta", "  recorded at least one sale"],
  ["pagando", "  paying"],
  ["vencidas", "  expired (read only)"],
];
const COMPANY_FIELDS = [
  "nombre",
  "creada",
  "creador",
  "operador",
  "plan",
  "estado",
  "fin_prueba",
  "prueba_negada",
  "proximo_cobro",
  "personas",
  "clientes",
  "productos",
  "ventas",
  "ultima_venta",
];

function fail(msg) {
  console.error("✗ " + msg);
  process.exit(1);
}

function argumentos(argv) {
  const a = { produccion: false, json: false, entrada: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--produccion") a.produccion = true;
    else if (argv[i] === "--json") a.json = true;
    else if (argv[i] === "--entrada") {
      a.entrada = argv[++i];
      if (!a.entrada) fail("--entrada needs a file path");
    } else fail("unknown argument " + argv[i] + " (expected --entrada FILE, --produccion, --json)");
  }
  return a;
}

function consultar(url, production) {
  if (!url) fail("ROUTERO_RESUMEN_PGURL is not set and no --entrada file was given (see herramientas/LEEME.md)");
  if (url.includes(PRODUCTION_REF) && !production)
    fail(
      "ROUTERO_RESUMEN_PGURL points at routero-produccion; pass --produccion to read it (read only, on Matias's request)"
    );
  const entry = "begin transaction read only;\n\\i " + SQL + "\nrollback;\n";
  const r = cp.spawnSync("psql", ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", url], {
    input: entry,
    encoding: "utf8",
    env: Object.assign({}, process.env, { PGOPTIONS: "-c default_transaction_read_only=on" }),
  });
  if (r.error) fail("could not run psql: " + r.error.message);
  if (r.status !== 0) fail("psql failed (exit " + r.status + "):\n" + (r.stderr || r.stdout).trim());
  const lines = r.stdout.split("\n").filter((l) => l.trim().startsWith("{"));
  if (lines.length !== 1) fail("expected one jsonb row from the query, got:\n" + r.stdout.slice(0, 500));
  return JSON.parse(lines[0]);
}

function leerEntrada(file) {
  let v;
  try {
    v = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    fail("could not read " + file + " as JSON: " + e.message);
  }
  if (Array.isArray(v)) {
    if (v.length !== 1 || !v[0] || typeof v[0] !== "object" || !("resumen" in v[0]))
      fail('expected [{ "resumen": {…} }] (one row), got an array of ' + v.length);
    v = v[0].resumen;
  }
  if (typeof v === "string") v = JSON.parse(v);
  return v;
}

/** Checks the shape so a changed query or a wrong file never prints a half-empty report as if it were fine. */
function validate(r) {
  if (!r || typeof r !== "object") fail("expected an object, got " + typeof r);
  for (const k of ["generado", "semana_desde", "totales", "empresas"])
    if (!(k in r)) fail("missing field '" + k + "' in the summary (got: " + Object.keys(r).join(", ") + ")");
  for (const [k] of TOTALS)
    if (!Number.isInteger(r.totales[k]))
      fail("totales." + k + " should be a whole number, got " + JSON.stringify(r.totales[k]));
  if (!Array.isArray(r.empresas)) fail("empresas should be a list");
  r.empresas.forEach((e, i) => {
    const missingOnes = COMPANY_FIELDS.filter((k) => !(k in e));
    const extraOnes = Object.keys(e).filter((k) => !COMPANY_FIELDS.includes(k));
    if (missingOnes.length || extraOnes.length)
      fail(
        "company #" + (i + 1) + ": missing [" + missingOnes.join(", ") + "], unexpected [" + extraOnes.join(", ") + "]"
      );
  });
  return r;
}

function date(v) {
  return v ? String(v).slice(0, 10) : "—";
}

function diasHasta(v, now) {
  if (!v) return "";
  const d = Math.ceil((new Date(v) - new Date(now)) / 864e5);
  return d >= 0 ? " (" + d + " d left)" : " (ended " + -d + " d ago)";
}

function report(r) {
  const out = [];
  out.push("Routero trial summary — " + String(r.generado).slice(0, 16).replace("T", " ") + " UTC");
  out.push("Week: since " + date(r.semana_desde));
  out.push("");
  const width = Math.max(...TOTALS.map(([, t]) => t.length));
  for (const [k, t] of TOTALS) out.push(t.padEnd(width + 2) + r.totales[k]);
  out.push("");
  if (!r.empresas.length) {
    out.push("No companies yet.");
    return out.join("\n");
  }
  out.push("Companies (newest first):");
  for (const e of r.empresas) {
    const brand = e.operador ? " [operator, not counted]" : "";
    out.push("- " + e.nombre + brand);
    out.push("    created " + date(e.creada) + " by " + (e.creador || "—"));
    const state = e.estado || "no subscription";
    const end = e.estado === "prueba" ? ", trial ends " + date(e.fin_prueba) + diasHasta(e.fin_prueba, r.generado) : "";
    const denied = e.prueba_negada ? ", trial denied (" + e.prueba_negada + ")" : "";
    out.push("    plan " + (e.plan || "—") + ", " + state + end + denied);
    out.push(
      "    " +
        e.personas +
        " people, " +
        e.clientes +
        " customers, " +
        e.productos +
        " products, " +
        e.ventas +
        " sales" +
        (e.ultima_venta ? ", last sale " + date(e.ultima_venta) : "")
    );
  }
  return out.join("\n");
}

const a = argumentos(process.argv.slice(2));
const r = validate(a.entrada ? leerEntrada(a.entrada) : consultar(process.env.ROUTERO_RESUMEN_PGURL, a.produccion));
console.log(a.json ? JSON.stringify(r, null, 2) : report(r));
