#!/usr/bin/env node
"use strict";
/* Rule "no secrets in the repository" (AGENTS.md, rule 4; docs/SECURITY.md §5). This repository is PUBLIC, so a secret that reaches a
   commit is a leaked secret. Checks every file tracked by git and fails if:

     1. a credential file is tracked: .env or .env.* (except .env.example), .pem, .p12, .pfx, .key, .keystore, .jks,
        .mobileprovision, id_rsa / id_ed25519;
     2. a text file contains something that looks like a secret's VALUE: the patterns the published-site check already refuses
        (verify-published-site.js SECRETOS: sb_secret_, private keys, service_role values, JWTs, Google and GitHub tokens…), plus
        Stripe secret/restricted keys and webhook secrets, AWS access keys, and a database URL with a password for a host that is not
        localhost.

   Known fake values used by the tests to prove that the build REFUSES secrets are listed in FALSOS below, each with the file it lives
   in. Never add a real value there: if this check finds a real secret, the fix is to rotate it (it is already public) and remove
   it, not to list it. Adding an entry is reviewed like any other change to a rule.

   Use: node herramientas/verify-no-secrets.js   (from app/ or anywhere; exit 1 on any finding, which is printed by file,
   line and kind, NEVER with the value). It runs in CI through tests/test_no_secrets.js.

   --historial checks every version of every file reachable from any ref instead of the current files. It needs a full clone, and pull
   request commits only count if their refs were fetched first (command in docs/SECURITY.md §7). It is not in CI: CI already refuses each
   new commit, so this is for an audit or after adding a pattern. */
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { SECRETOS: SECRETS } = require("./verify-published-site.js");

const ROOT = path.join(__dirname, "..", "..");
const THIS_FILE = "app/herramientas/verify-no-secrets.js";

const CREDENTIAL_FILE =
  /(^|\/)(\.env(\.(?!example$)[^/]+)?|id_(rsa|dsa|ecdsa|ed25519)|[^/]+\.(pem|p12|pfx|key|keystore|jks|mobileprovision))$/i;

/* The pilot project's public URL/key is a published-site rule (it must not ship), not a secret: docs name that project on purpose. */
const PATTERNS = SECRETS.filter(([, what]) => !/PILOTO/.test(what)).concat([
  [/\b[sr]k_(live|test)_[0-9A-Za-z]{10,}/, "Stripe secret or restricted key"],
  [/\bwhsec_[0-9A-Za-z]{16,}/, "Stripe webhook secret"],
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/, "AWS access key"],
  [
    /\bpostgres(?:ql)?:\/\/[^\s:/@'"`]+:[^\s@/'"`]+@(?!(localhost|127\.0\.0\.1|host)[:/\s'"`]|(localhost|127\.0\.0\.1|host)$)/m,
    "database URL with a password",
  ],
]);

/* [file, exact fake value]: test fixtures that exist to prove a secret is refused. This list itself is excused for these values. */
const FAKES = [
  [".github/workflows/pruebas.yml", "sb_secret_abcdefghijklmnop"],
  ["app/tests/test_csp.js", "sb_secret_abcdefghijklmnop"],
  ["app/tests/test_csp.js", "eyJhbGciOiJIUzI1NiIsInR5cCI6.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoi.abcdefghijklmnop"],
  ["app/tests/test_csp.js", "-----BEGIN PRIVATE KEY-----"],
  ["app/tests/test_csp.js", "service_role:'abcdefghijklmnopqrstuvwxyz'"],
];

const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|mp4|mov|pdf|zip|gz|bundle|jar|aar|so|dylib)$/i;

function gitFiles() {
  const r = cp.spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error("git ls-files failed: " + r.stderr);
  return r.stdout.split("\0").filter(Boolean);
}

/* Findings in one text, as "line N: kind". The value itself is never returned. */
function checkText(file, text) {
  let clean = text;
  FAKES.forEach(([f, value]) => {
    if (f === file || file === THIS_FILE) clean = clean.split(value).join("x".repeat(value.length));
  });
  const findings = [];
  clean.split("\n").forEach((line, i) => {
    PATTERNS.forEach(([re, what]) => {
      if (re.test(line)) findings.push("line " + (i + 1) + ": " + what);
    });
  });
  return findings;
}

function verificar(files) {
  const failures = [];
  (files || gitFiles()).forEach((f) => {
    if (CREDENTIAL_FILE.test(f)) {
      failures.push(
        f + ": credential file tracked by git (remove it from git, add it to .gitignore, rotate what it held)"
      );
      return;
    }
    if (BINARY.test(f)) return;
    const route = path.join(ROOT, f);
    let text;
    try {
      text = fs.readFileSync(route, "utf8");
    } catch (e) {
      return; // deleted in the working tree but still in the index
    }
    if (text.includes("\0")) return; // binary
    checkText(f, text).forEach((h) => failures.push(f + " " + h));
  });
  if (path.join(ROOT, THIS_FILE) !== __filename) failures.push(THIS_FILE + ": ESTE_ARCHIVO no longer names this file.");
  /* A stale fake entry would hide nothing, but it would make the list lie: every entry must still be found where it says. */
  FAKES.forEach(([f, value]) => {
    let text = "";
    try {
      text = fs.readFileSync(path.join(ROOT, f), "utf8");
    } catch (e) {}
    if (!text.includes(value))
      failures.push(f + ": a FALSOS entry is no longer in this file. Remove it from verify-no-secrets.js.");
  });
  return failures;
}

/* Fake values are excused in any path here: files were renamed over time and FAKES only names where they live today. */
function checkHistory(root) {
  const git = (args, input) => {
    const r = cp.spawnSync("git", args, { cwd: root || ROOT, input, maxBuffer: 1024 * 1024 * 1024 });
    if (r.status !== 0) throw new Error("git " + args[0] + " failed: " + (r.error || r.stderr));
    return r.stdout;
  };
  if (git(["rev-parse", "--is-shallow-repository"]).toString().trim() === "true")
    throw new Error("this is a shallow clone: run git fetch --unshallow first, or most of the history is not checked.");
  const names = new Map();
  git(["rev-list", "--objects", "--all"])
    .toString()
    .split("\n")
    .forEach((line) => {
      const i = line.indexOf(" ");
      if (i > 0 && line.length > i + 1) names.set(line.slice(0, i), line.slice(i + 1));
    });
  const failures = [];
  const out = git(["cat-file", "--batch"], [...names.keys()].join("\n") + "\n");
  let versions = 0;
  for (let i = 0; i < out.length;) {
    const end = out.indexOf(10, i);
    const [id, type, size] = out.toString("utf8", i, end).split(" ");
    const body = out.subarray(end + 1, end + 1 + Number(size));
    i = end + 1 + Number(size) + 1;
    if (type !== "blob") continue;
    versions++;
    const where = names.get(id) + " (version " + id.slice(0, 10) + ")";
    if (CREDENTIAL_FILE.test(names.get(id))) failures.push(where + ": credential file");
    if (BINARY.test(names.get(id)) || body.includes(0)) continue;
    let text = body.toString("utf8");
    FAKES.forEach(([, value]) => {
      text = text.split(value).join("x".repeat(value.length));
    });
    checkText(names.get(id), text).forEach((h) => failures.push(where + " " + h));
  }
  return { failures, versions };
}

if (require.main === module && process.argv.includes("--historial")) {
  const { failures, versions } = checkHistory();
  if (failures.length) {
    console.error(
      "✗ History: " +
        failures.length +
        " finding(s) in " +
        versions +
        " file versions (values not shown). A real one is already public: rotate it; rewriting history does not undo the leak\n  " +
        failures.join("\n  ")
    );
    process.exitCode = 1;
  } else console.log("✓ History: no credential files and no secret-looking values in " + versions + " file versions");
} else if (require.main === module) {
  const failures = verificar();
  if (failures.length) {
    console.error(
      "✗ No-secrets rule: " + failures.length + " finding(s) (values not shown)\n  " + failures.join("\n  ")
    );
    process.exitCode = 1;
  } else console.log("✓ No-secrets rule: no credential files and no secret-looking values in the files tracked by git");
}

module.exports = {
  verificar,
  revisarHistorial: checkHistory,
  revisarTexto: checkText,
  ARCHIVO_CREDENCIAL: CREDENTIAL_FILE,
  PATRONES: PATTERNS,
  FALSOS: FAKES,
};
