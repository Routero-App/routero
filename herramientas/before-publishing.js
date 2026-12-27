#!/usr/bin/env node
/* =====================================================================
   herramientas/before-publishing.js — What a test → prod publish would carry, and whether it can go (READ ONLY)
   Uso: node herramientas/before-publishing.js            (fetches origin/prod and origin/test first)
        node herramientas/before-publishing.js --sin-fetch (uses the refs already in this clone)
   It never pushes, merges or writes anything. It prints:
     1. the commits origin/prod..origin/test and whether prod is a fast-forward of test (no merge, no force);
     2. GitHub Actions on the tip of test (via `gh api`, if `gh` is installed and signed in): must be "success";
     3. what needs a hand step on publish day: new migrations (apply them on routero-produccion at the same time),
        changed Edge Functions (deploy), legal texts (app/legal/: counsel + activar-legales.sql), payment switches
        (pagosHabilitados), Cloudflare/Codemagic config, and the native app.
   Exit 0 = nothing blocks (the hand steps still apply); exit 1 = something blocks (not a fast-forward, CI not green, unknown CI).
   ===================================================================== */
"use strict";
var cp = require("node:child_process");

var args = process.argv.slice(2);
var ROOT = cp.execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
function git(a) {
  return cp.execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();
}
function lines(s) {
  return s ? s.split("\n").filter(Boolean) : [];
}

if (args.indexOf("--sin-fetch") < 0)
  git([
    "fetch",
    "-q",
    "origin",
    "+refs/heads/prod:refs/remotes/origin/prod",
    "+refs/heads/test:refs/remotes/origin/test",
  ]);
var PROD = "origin/prod",
  TEST = "origin/test";
var punta, base;
try {
  punta = git(["rev-parse", "--verify", "-q", TEST]);
  base = git(["rev-parse", "--verify", "-q", PROD]);
} catch (e) {
  console.error("✗ " + PROD + " or " + TEST + " is not in this clone: run without --sin-fetch (it fetches both)");
  process.exit(1);
}
var bloquea = [];

console.log("== 1. What goes out (" + PROD + " " + base.slice(0, 7) + " → " + TEST + " " + punta.slice(0, 7) + ")");
var commits = lines(git(["log", "--oneline", "--no-decorate", PROD + ".." + TEST]));
if (!commits.length) {
  console.log("  Nothing: prod already has everything in test.");
  process.exit(0);
}
commits.forEach(function (c) {
  console.log("  " + c);
});
var ff = true;
try {
  git(["merge-base", "--is-ancestor", PROD, TEST]);
} catch (e) {
  ff = false;
}
console.log(
  ff ? "  ✓ fast-forward (prod is an ancestor of test)" : "  ✗ NOT a fast-forward: prod has commits test lacks"
);
if (!ff) bloquea.push("prod is not an ancestor of test");

console.log("\n== 2. CI on the tip of test");
var ci = null;
try {
  var repo = git(["remote", "get-url", "origin"])
    .replace(/^.*github\.com[:/]/, "")
    .replace(/\.git$/, "")
    .replace(/^.*\/git\//, "");
  var r = cp.execFileSync(
    "gh",
    [
      "api",
      "repos/" + repo + "/commits/" + punta + "/check-runs?per_page=100",
      "--jq",
      ".check_runs[] | [.name,.status,.conclusion] | @tsv",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
  );
  ci = lines(r).map(function (l) {
    var p = l.split("\t");
    return { nombre: p[0], estado: p[1], fin: p[2] };
  });
} catch (e) {
  ci = null;
}
if (!ci) {
  console.log(
    "  ? could not read CI (no `gh`, not signed in, or no network): open GitHub Actions and check the tip by hand"
  );
  bloquea.push("CI unknown");
} else {
  // Not a check of the code: the hourly outage alert waiting to start its next run (vigilancia.yml), pending almost all the time.
  ci = ci.filter(function (x) {
    return !(x.nombre === "La próxima, en una hora" && x.estado === "waiting");
  });
  var bad = ci.filter(function (x) {
    return x.estado !== "completed" || ["success", "skipped", "neutral"].indexOf(x.fin) < 0;
  });
  ci.forEach(function (x) {
    console.log("  " + (bad.indexOf(x) < 0 ? "✓" : "✗") + " " + x.nombre + ": " + (x.fin || x.estado));
  });
  if (!ci.length) bloquea.push("no CI run on the tip of test");
  else if (bad.length) bloquea.push(bad.length + " CI check(s) not green");
}

console.log("\n== 3. Hand steps this publish needs");
var files = lines(git(["diff", "--name-status", PROD, TEST]));
function changedOnes(re) {
  return files
    .map(function (l) {
      var p = l.split("\t");
      return { estado: p[0], ruta: p[p.length - 1] };
    })
    .filter(function (x) {
      return re.test(x.ruta);
    });
}
var steps = [
  [
    /^supabase\/migrations\/.+\.sql$/,
    "New or changed migrations: apply them on routero-produccion when prod is pushed (same moment)",
  ],
  [/^supabase\/functions\//, "Edge Functions changed: deploy them to routero-produccion"],
  [/^app\/legal\//, "Legal texts or config changed: counsel review, then app/legal/activar-legales.sql on production"],
  [
    /(^|\/)config\.json$/,
    "A config.json changed: check pagosHabilitados and contact data (venta/config.json, app/legal/config.json)",
  ],
  [
    /^(herramientas\/build-pages\.js|\.github\/|app\/next\.config|venta\/next\.config|.*_headers$)/,
    "Build, CI or headers changed: watch both Cloudflare Pages deploys",
  ],
  [/^app\/native-app\/|^codemagic\.ya?ml$|capacitor/, "Native app changed: rebuild in Codemagic against production"],
];
var alguno = false;
steps.forEach(function (p) {
  var l = changedOnes(p[0]);
  if (!l.length) return;
  alguno = true;
  console.log("  • " + p[1] + ":");
  l.forEach(function (x) {
    console.log("      " + x.estado + " " + x.ruta);
  });
});
if (!alguno)
  console.log("  None: only app/site code and docs. Cloudflare Pages deploys both sites from prod on its own.");
console.log(
  "  • Always, after the push: both Cloudflare Pages deploys say success, and sign in on app.routerodispatch.com once."
);

console.log("");
if (bloquea.length) {
  console.log("✗ Do not publish yet: " + bloquea.join("; "));
  process.exit(1);
}
console.log("✓ Nothing blocks. Publishing still needs Matías's explicit OK (AGENTS.md rule 3).");
