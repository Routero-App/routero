/* =====================================================================
   pruebas/prueba_resumen_pruebas_pg.js — The weekly trial summary (herramientas/resumen-pruebas.sql + .js) against REAL PostgreSQL
   Usage: PGURL=postgres://user:pass@localhost:5432 node pruebas/prueba_resumen_pruebas_pg.js
   Without PGURL it is skipped (correr.js skips it; supabase/pruebas/sql.sh runs it). NEVER point PGURL at a real Supabase: it creates
   and drops a database.
   Builds the full schema, creates companies through the real routero_private.crear_empresa (so the trial row is the one the app
   gets), then checks every total and every company row of the summary, that operators are left out of the totals, that the runner
   really reads in a read-only transaction, and that it fails loudly (production without --produccion, a wrong input shape, a bad URL).
   ===================================================================== */
"use strict";
var PGURL = process.env.PGURL;
if (!PGURL) {
  console.log("(omitida: falta PGURL, prueba contra PostgreSQL real)");
  process.exit(0);
}
var cp = require("node:child_process"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
var RAIZ = path.join(__dirname, "..", ".."),
  BD = "lp_resumen_" + process.pid,
  RUNNER = path.join(RAIZ, "herramientas", "resumen-pruebas.js");

function baseUrl(db) {
  return PGURL.replace(/\/$/, "") + "/" + db;
}
function psql(url, sql) {
  var r = cp.spawnSync("psql", ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", url], {
    input: sql,
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error("psql: " + r.stderr.trim());
  return r.stdout.trim();
}
function correr(args, env) {
  return cp.spawnSync(process.execPath, [RUNNER].concat(args), {
    encoding: "utf8",
    env: Object.assign({}, process.env, { ROUTERO_RESUMEN_PGURL: "" }, env || {}),
  });
}
var pasos = 0;
function ok(cond, msg) {
  assert.ok(cond, msg);
  pasos++;
  console.log("✓ " + msg);
}

var U = {
  op: "a5000000-0000-4000-8000-000000000001",
  a: "a5000000-0000-4000-8000-00000000000a",
  b: "a5000000-0000-4000-8000-00000000000b",
  c: "a5000000-0000-4000-8000-00000000000c",
  d: "a5000000-0000-4000-8000-00000000000d",
};

function preparar() {
  var admin = baseUrl("postgres");
  psql(admin, "drop database if exists " + BD + ";\ncreate database " + BD + ";\n");
  ["anon", "authenticated", "service_role"].forEach(function (r) {
    psql(admin, "do $$ begin create role " + r + "; exception when duplicate_object then null; end $$;");
  });
  var boot = fs
    .readFileSync(path.join(RAIZ, "supabase/pruebas/boot.sql"), "utf8")
    .split("\n")
    .filter(function (l) {
      return !/^create role/.test(l);
    })
    .join("\n");
  psql(baseUrl(BD), boot);
  psql(baseUrl(BD), fs.readFileSync(path.join(RAIZ, "supabase/pruebas/storage_boot.sql"), "utf8"));
  var dirMig = path.join(RAIZ, "supabase/migrations");
  fs.readdirSync(dirMig)
    .filter(function (n) {
      return /\.sql$/.test(n);
    })
    .sort()
    .forEach(function (m) {
      psql(baseUrl(BD), fs.readFileSync(path.join(dirMig, m), "utf8"));
    });
  function crear(usuario, nombre) {
    return psql(
      baseUrl(BD),
      "select set_config('request.jwt.claim.sub','" +
        usuario +
        "',false);\n" +
        "select (routero_private.crear_empresa('" +
        nombre +
        "')->>'empresa_id');"
    )
      .split("\n")
      .pop();
  }
  psql(
    baseUrl(BD),
    "insert into auth.users(id,email,created_at) values" +
      " ('" +
      U.op +
      "','operator@example.com',now()-interval '30 days')," +
      " ('" +
      U.a +
      "','alpha@example.com',now()-interval '1 day')," +
      " ('" +
      U.b +
      "','beta@example.com',now()-interval '10 days')," +
      " ('" +
      U.c +
      "','nocompany@example.com',now()-interval '2 days')," +
      " ('" +
      U.d +
      "','delta@example.com',now()-interval '3 days');\n" +
      "insert into routero_private.operadores(usuario_id) values ('" +
      U.op +
      "');"
  );
  var E = {
    op: crear(U.op, "Operator Sandbox"),
    a: crear(U.a, "Alpha Supply"),
    b: crear(U.b, "Beta Foods"),
    d: crear(U.d, "Delta Drinks"),
  };
  Object.keys(E).forEach(function (k) {
    assert.match(E[k], /^[0-9a-f-]{36}$/, "company " + k + " was created (got " + E[k] + ")");
  });
  psql(
    baseUrl(BD),
    [
      "update public.empresas set creada_en = now() - interval '10 days' where id = '" + E.b + "';",
      "update public.empresas set creada_en = now() - interval '20 days' where id = '" + E.op + "';",
      "update routero_private.suscripciones set fin_prueba = now() + interval '3 days' where empresa_id = '" +
        E.a +
        "';",
      "update routero_private.suscripciones set plan_id = 'basico', estado = 'activa', fin_prueba = null where empresa_id = '" +
        E.b +
        "';",
      "update routero_private.suscripciones set estado = 'vencida', prueba_negada = 'ip', fin_prueba = now() where empresa_id = '" +
        E.d +
        "';",
      "insert into public.clientes(empresa_id,id) values ('" + E.b + "','c5000000-0000-4000-8000-0000000000b1');",
      "insert into public.productos(empresa_id,id) values ('" +
        E.b +
        "','b5000000-0000-4000-8000-0000000000b1'),('" +
        E.b +
        "','b5000000-0000-4000-8000-0000000000b2');",
      "insert into public.ventas(empresa_id,id,cliente_id) values ('" +
        E.b +
        "','e5000000-0000-4000-8000-0000000000b1','c5000000-0000-4000-8000-0000000000b1');",
    ].join("\n")
  );
}

try {
  preparar();
  var url = baseUrl(BD);

  // 1. totals and rows
  var r = correr(["--json"], { ROUTERO_RESUMEN_PGURL: url });
  assert.equal(r.status, 0, "runner failed: " + r.stderr);
  var s = JSON.parse(r.stdout);
  assert.deepEqual(
    s.totales,
    {
      cuentas: 4,
      cuentas_nuevas_semana: 3,
      cuentas_sin_empresa: 1,
      empresas: 3,
      empresas_nuevas_semana: 2,
      en_prueba: 1,
      prueba_termina_esta_semana: 1,
      prueba_negada: 1,
      con_venta: 1,
      pagando: 1,
      vencidas: 1,
      por_estado: { prueba: 1, activa: 1, vencida: 1 },
    },
    "totals"
  );
  ok(
    true,
    "totals: accounts, new this week, no company, trial / ending / denied / paying / expired, with a sale (operator left out)"
  );
  var nombres = s.empresas.map(function (e) {
    return e.nombre;
  });
  ok(
    nombres.length === 4 && nombres.indexOf("Operator Sandbox") >= 0,
    "all 4 companies listed, the operator's one too"
  );
  var op = s.empresas.filter(function (e) {
    return e.nombre === "Operator Sandbox";
  })[0];
  ok(op.operador === true && op.creador === "operator@example.com", "the operator's company is flagged operador");
  var beta = s.empresas.filter(function (e) {
    return e.nombre === "Beta Foods";
  })[0];
  ok(
    beta.plan === "basico" &&
      beta.estado === "activa" &&
      beta.clientes === 1 &&
      beta.productos === 2 &&
      beta.ventas === 1 &&
      !!beta.ultima_venta &&
      beta.personas === 1,
    "paying company: plan, state, 1 person, 1 customer, 2 products, 1 sale and its date"
  );
  var alpha = s.empresas.filter(function (e) {
    return e.nombre === "Alpha Supply";
  })[0];
  ok(
    alpha.estado === "prueba" && alpha.plan === "prueba" && !!alpha.fin_prueba && alpha.ventas === 0,
    "trial company from the real company creation: plan prueba with an end date"
  );
  ok(
    s.empresas[s.empresas.length - 1].nombre === "Operator Sandbox",
    "newest first (the operator's company is the oldest)"
  );

  // 2. the text report
  var t = correr([], { ROUTERO_RESUMEN_PGURL: url });
  ok(
    t.status === 0 &&
      /trial ends in the next 7 days\s+1/.test(t.stdout) &&
      /Alpha Supply/.test(t.stdout) &&
      /\[operator, not counted\]/.test(t.stdout) &&
      /d left\)/.test(t.stdout),
    "text report prints the totals, the companies and the days left"
  );

  // 3. same answer twice, and nothing written
  var antes = psql(
    url,
    "select md5((select string_agg(e::text, ',' order by e.id) from public.empresas e) || (select string_agg(s::text, ',' order by s.empresa_id) from routero_private.suscripciones s) || (select count(*) from auth.users));"
  );
  var r2 = correr(["--json"], { ROUTERO_RESUMEN_PGURL: url });
  var s2 = JSON.parse(r2.stdout);
  ok(
    JSON.stringify(s2.totales) === JSON.stringify(s.totales) && s2.empresas.length === s.empresas.length,
    "second run gives the same totals and rows"
  );
  ok(
    psql(
      url,
      "select md5((select string_agg(e::text, ',' order by e.id) from public.empresas e) || (select string_agg(s::text, ',' order by s.empresa_id) from routero_private.suscripciones s) || (select count(*) from auth.users));"
    ) === antes,
    "running it writes nothing"
  );

  // 4. the runner's transaction really is read only: the same psql setup refuses a write
  var w = cp.spawnSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", url], {
    input: "begin transaction read only;\ninsert into public.empresas(nombre) values ('x');\nrollback;\n",
    encoding: "utf8",
    env: Object.assign({}, process.env, { PGOPTIONS: "-c default_transaction_read_only=on" }),
  });
  ok(
    w.status !== 0 && /read-only transaction/.test(w.stderr),
    "a write inside the runner's transaction is refused (read-only transaction)"
  );
  ok(
    /begin transaction read only/.test(fs.readFileSync(RUNNER, "utf8")),
    "the runner opens that read-only transaction"
  );

  // 5. --entrada: the Supabase MCP answer shape ([{ resumen: {...} }]) gives the same report
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "resumen-"));
  var f = path.join(tmp, "mcp.json");
  fs.writeFileSync(f, JSON.stringify([{ resumen: s }]));
  var e = correr(["--entrada", f]);
  ok(
    e.status === 0 &&
      e.stdout === t.stdout.replace(/— .* UTC/, "— " + String(s.generado).slice(0, 16).replace("T", " ") + " UTC"),
    "--entrada with the MCP rows formats the same report"
  );

  // 6. fails loudly
  var sin = correr([]);
  ok(
    sin.status === 1 && /ROUTERO_RESUMEN_PGURL is not set/.test(sin.stderr),
    "no URL and no --entrada: exit 1 and says what is missing"
  );
  var prod = correr([], { ROUTERO_RESUMEN_PGURL: "postgres://x@db.nmecjumlqrandgsraisx.supabase.co:5432/postgres" });
  ok(
    prod.status === 1 && /--produccion/.test(prod.stderr),
    "production URL without --produccion is refused before connecting"
  );
  var mala = correr([], { ROUTERO_RESUMEN_PGURL: baseUrl("no_existe_" + process.pid) });
  ok(mala.status === 1 && /psql failed/.test(mala.stderr), "a database that does not exist: exit 1 with psql's error");
  var roto = JSON.parse(JSON.stringify(s));
  delete roto.totales.pagando;
  fs.writeFileSync(f, JSON.stringify(roto));
  var rr = correr(["--entrada", f]);
  ok(
    rr.status === 1 && /totales\.pagando should be a whole number/.test(rr.stderr),
    "a summary missing a total is refused, naming the field"
  );
  roto = JSON.parse(JSON.stringify(s));
  roto.empresas[0].extra = 1;
  fs.writeFileSync(f, JSON.stringify(roto));
  rr = correr(["--entrada", f]);
  ok(
    rr.status === 1 && /unexpected \[extra\]/.test(rr.stderr),
    "a company row with an unknown field is refused, naming it"
  );
  fs.writeFileSync(f, JSON.stringify([{ otra: 1 }, { otra: 2 }]));
  rr = correr(["--entrada", f]);
  ok(rr.status === 1 && /one row/.test(rr.stderr), "a result with the wrong rows is refused");
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("prueba_resumen_pruebas_pg: " + pasos + " checks OK");
} finally {
  try {
    psql(baseUrl("postgres"), "drop database if exists " + BD + ";");
  } catch (e) {
    console.error("could not drop " + BD + ": " + e.message);
  }
}
