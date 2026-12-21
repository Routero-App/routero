#!/usr/bin/env node
"use strict";
/* Rule "no secrets in the repository" (AGENTS.md, rule 4; docs/SECURITY.md §5). This repository is PUBLIC, so a secret that reaches a
   commit is a leaked secret. Checks every file tracked by git and fails if:

     1. a credential file is tracked: .env or .env.* (except .env.example), .pem, .p12, .pfx, .key, .keystore, .jks,
        .mobileprovision, id_rsa / id_ed25519;
     2. a text file contains something that looks like a secret's VALUE: the patterns the published-site check already refuses
        (verificar-sitio-publicado.js SECRETOS: sb_secret_, private keys, service_role values, JWTs, Google and GitHub tokens…), plus
        Stripe secret/restricted keys and webhook secrets, AWS access keys, and a database URL with a password for a host that is not
        localhost.

   Known fake values used by the tests to prove that the build REFUSES secrets are listed in FALSOS below, each with the file it lives
   in. Never add a real value there: if this check finds a real secret, the fix is to rotate it (it is already public) and remove
   it, not to list it. Adding an entry is reviewed like any other change to a rule.

   Only the current files are checked, not git history: GitHub secret scanning covers history (it is a repository setting Matias turns
   on). Use: node herramientas/verificar-sin-secretos.js   (from app/ or anywhere; exit 1 on any finding, which is printed by file,
   line and kind, NEVER with the value). It runs in CI through pruebas/prueba_sin_secretos.js. */
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { SECRETOS: SECRETS } = require("./verificar-sitio-publicado.js");

const ROOT = path.join(__dirname, "..", "..");
const THIS_FILE = "app/herramientas/verificar-sin-secretos.js";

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
  ["app/pruebas/prueba_csp.js", "sb_secret_abcdefghijklmnop"],
  [
    "app/pruebas/prueba_csp.js",
    "eyJhbGciOiJIUzI1NiIsInR5cCI6.eyJyb2xlIjoic2VydmljZV9yb2xlIiwiaXNzIjoi.abcdefghijklmnop",
  ],
  ["app/pruebas/prueba_csp.js", "-----BEGIN PRIVATE KEY-----"],
  ["app/pruebas/prueba_csp.js", "service_role:'abcdefghijklmnopqrstuvwxyz'"],
];

const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|mp4|mov|pdf|zip|gz|bundle|jar|aar|so|dylib)$/i;

function archivosDeGit() {
  const r = cp.spawnSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error("git ls-files failed: " + r.stderr);
  return r.stdout.split("\0").filter(Boolean);
}

/* Findings in one text, as "line N: kind". The value itself is never returned. */
function revisarTexto(file, text) {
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
  (files || archivosDeGit()).forEach((f) => {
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
    revisarTexto(f, text).forEach((h) => failures.push(f + " " + h));
  });
  if (path.join(ROOT, THIS_FILE) !== __filename) failures.push(THIS_FILE + ": ESTE_ARCHIVO no longer names this file.");
  /* A stale fake entry would hide nothing, but it would make the list lie: every entry must still be found where it says. */
  FAKES.forEach(([f, value]) => {
    let text = "";
    try {
      text = fs.readFileSync(path.join(ROOT, f), "utf8");
    } catch (e) {}
    if (!text.includes(value))
      failures.push(f + ": a FALSOS entry is no longer in this file. Remove it from verificar-sin-secretos.js.");
  });
  return failures;
}

if (require.main === module) {
  const failures = verificar();
  if (failures.length) {
    console.error(
      "✗ No-secrets rule: " + failures.length + " finding(s) (values not shown)\n  " + failures.join("\n  ")
    );
    process.exitCode = 1;
  } else console.log("✓ No-secrets rule: no credential files and no secret-looking values in the files tracked by git");
}

module.exports = { verificar, revisarTexto, ARCHIVO_CREDENCIAL: CREDENTIAL_FILE, PATRONES: PATTERNS, FALSOS: FAKES };
