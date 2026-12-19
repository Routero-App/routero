#!/usr/bin/env node
"use strict";
/* The whole local check before pushing to `test`, in one command, with one summary at the end (AGENTS.md, "How to work here", step 2).
   It runs the same commands CI's "Lógica" job runs, in order, keeps going after a failure so the summary is complete, and exits 1 if
   any step failed. Each step's full output goes to a log file; the summary shows the last lines of every failed step.

     node herramientas/verificar.js              Node tests (app + sales site), local build, types, format, no-HTML rule
     node herramientas/verificar.js --humo       + the browser "humo" group (about 5 minutes, needs Google Chrome)
     node herramientas/verificar.js --sql        + the SQL suite (needs PGURL to a THROWAWAY PostgreSQL, never a Supabase project)
     node herramientas/verificar.js --solo tipos,formato    only the named steps (names in the summary)

   It never pushes, deploys or touches a real server. If app/ or venta/ have no node_modules it stops and says which `npm ci` to run.
   It also fails if the run changed a file tracked by git (a check that rewrites files would otherwise look green). */
const cp = require("node:child_process"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");

const RAIZ = path.join(__dirname, "..");
const SIN_SUPABASE = { ROUTERO_SUPABASE_URL: undefined, ROUTERO_SUPABASE_KEY: undefined }; // local build: sign-in off (as CI)

const PASOS = [
  { nombre: "node-app", cwd: "app", cmd: ["node", "pruebas/correr.js"], que: "Node tests of the app" },
  { nombre: "node-venta", cwd: "venta", cmd: ["node", "pruebas/correr.js"], que: "Node tests of the sales site" },
  {
    nombre: "build",
    cwd: "app",
    cmd: ["node", "build.js"],
    env: SIN_SUPABASE,
    que: "local build (no Supabase variables)",
  },
  { nombre: "tipos", cwd: "app", cmd: ["npm", "run", "--silent", "typecheck"], que: "types: Next shell" },
  {
    nombre: "tipos-runtime",
    cwd: "app",
    cmd: ["npm", "run", "--silent", "typecheck:runtime"],
    que: "types: runtime (JSDoc)",
  },
  {
    nombre: "tipos-pruebas",
    cwd: "app",
    cmd: ["npm", "run", "--silent", "typecheck:pruebas"],
    que: "types: app browser tests",
  },
  {
    nombre: "tipos-venta",
    cwd: "venta",
    cmd: ["npm", "run", "--silent", "typecheck:pruebas"],
    que: "types: sales-site tests and tools",
  },
  {
    nombre: "formato",
    cwd: "app",
    cmd: ["npm", "run", "--silent", "format:check"],
    que: "format (Prettier, whole repo)",
  },
  {
    nombre: "sin-html",
    cwd: "app",
    cmd: ["node", "herramientas/verificar-sin-html.js"],
    que: "no HTML in the source (rule 9)",
  },
  {
    nombre: "humo",
    cwd: "app",
    cmd: ["node", "pruebas/correr.js", "--grupo", "humo", "--trabajadores", "4"],
    que: "browser smoke group",
    opcion: "--humo",
  },
  {
    nombre: "sql",
    cwd: ".",
    cmd: ["bash", "supabase/pruebas/sql.sh"],
    que: "SQL suite (throwaway PostgreSQL)",
    opcion: "--sql",
  },
];

function fallar(msg) {
  console.error("✗ " + msg);
  process.exit(1);
}

function elegir(argv) {
  const extra = new Set(argv.filter((a) => a === "--humo" || a === "--sql"));
  const i = argv.indexOf("--solo");
  const solo = i >= 0 ? (argv[i + 1] || "").split(",").filter(Boolean) : null;
  const conocidos = new Set(["--humo", "--sql", "--solo"].concat(solo ? [argv[i + 1]] : []));
  const raro = argv.filter((a) => !conocidos.has(a));
  if (raro.length) fallar("unknown argument " + raro.join(" ") + " (expected --humo, --sql, --solo a,b)");
  if (solo) {
    const nombres = PASOS.map((p) => p.nombre);
    const malos = solo.filter((n) => !nombres.includes(n));
    if (!solo.length || malos.length)
      fallar("--solo: unknown step(s) " + malos.join(", ") + " (steps: " + nombres.join(", ") + ")");
    return PASOS.filter((p) => solo.includes(p.nombre));
  }
  return PASOS.filter((p) => !p.opcion || extra.has(p.opcion));
}

function gitEstado() {
  const r = cp.spawnSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: RAIZ, encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
}

function correr(paso, dirLogs) {
  const env = Object.assign({}, process.env);
  for (const [k, v] of Object.entries(paso.env || {})) if (v === undefined) delete env[k];
  const log = path.join(dirLogs, paso.nombre + ".log");
  const t0 = Date.now();
  const r = cp.spawnSync(paso.cmd[0], paso.cmd.slice(1), {
    cwd: path.join(RAIZ, paso.cwd),
    env,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
  });
  const salida = (r.stdout || "") + (r.stderr || "") + (r.error ? "\n" + r.error.message : "");
  fs.writeFileSync(log, salida);
  return {
    paso,
    ok: r.status === 0,
    codigo: r.error ? r.error.message : r.status,
    s: (Date.now() - t0) / 1000,
    log,
    salida,
  };
}

function main() {
  const pasos = elegir(process.argv.slice(2));
  for (const d of ["app", "venta"])
    if (pasos.some((p) => p.cwd === d) && !fs.existsSync(path.join(RAIZ, d, "node_modules")))
      fallar(d + "/node_modules is missing: run  npm ci --prefix " + d + " --workspaces=false  first");
  if (pasos.some((p) => p.nombre === "sql") && !process.env.PGURL)
    fallar(
      "--sql needs PGURL (a throwaway PostgreSQL, e.g. postgres://postgres:pass@localhost:5432; never a Supabase project)"
    );
  const dirLogs = fs.mkdtempSync(path.join(os.tmpdir(), "routero-verificar-"));
  const antes = gitEstado();
  const res = [];
  for (const p of pasos) {
    process.stdout.write("→ " + p.nombre.padEnd(14) + p.que + " … ");
    const r = correr(p, dirLogs);
    console.log((r.ok ? "✓" : "✗ (exit " + r.codigo + ")") + " " + r.s.toFixed(1) + " s");
    res.push(r);
  }
  const despues = gitEstado();
  const cambiados = antes !== null && despues !== null && antes !== despues;

  console.log("\n== Summary");
  for (const r of res)
    console.log((r.ok ? "  ✓ " : "  ✗ ") + r.paso.nombre.padEnd(14) + r.s.toFixed(1).padStart(7) + " s  " + r.paso.que);
  const malos = res.filter((r) => !r.ok);
  for (const r of malos) {
    const cola = r.salida.trimEnd().split("\n").slice(-25).join("\n");
    console.log("\n── " + r.paso.nombre + " failed: (cd " + r.paso.cwd + " && " + r.paso.cmd.join(" ") + ")\n" + cola);
    console.log("   full log: " + r.log);
  }
  if (cambiados) {
    console.log("\n✗ the run changed files tracked by git (git status before/after differ):");
    console.log(despues || "(clean now)");
  }
  const total = res.reduce((a, r) => a + r.s, 0);
  const ok = !malos.length && !cambiados;
  console.log(
    "\n" +
      (ok ? "✓ all " : "✗ " + malos.length + " of ") +
      res.length +
      " steps " +
      (ok ? "passed" : "failed") +
      " in " +
      total.toFixed(0) +
      " s. Logs: " +
      dirLogs
  );
  process.exit(ok ? 0 : 1);
}

main();
