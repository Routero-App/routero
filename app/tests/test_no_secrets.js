/* =====================================================================
   tests/test_no_secrets.js — The no-secrets rule (AGENTS.md, rule 4), enforced in CI.
   1. The whole repository passes herramientas/verify-no-secrets.js: no credential file in git and no secret-looking value.
   2. The detector itself: it catches each kind of secret (the samples are built at run time, so this file holds none), it does
      NOT flag what is safe (publishable keys, localhost database URLs, placeholders, .env.example), a fake value is only
      excused in the file it is listed for, and a finding never prints the value.
   Use: node tests/test_no_secrets.js
   ===================================================================== */
"use strict";
var rule = require("../herramientas/verify-no-secrets.js");

var ok = 0,
  bad = 0;
function check(name, f) {
  try {
    f();
    ok++;
    console.log("✓ " + name);
  } catch (e) {
    bad++;
    console.log("✗ " + name + " → " + e.message);
  }
}
function j() {
  return Array.prototype.join.call(arguments, "");
}
var LETRAS = "aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z";

check("the repository follows the rule", function () {
  var failures = rule.verificar();
  if (failures.length) throw new Error(failures.length + " finding(s):\n    " + failures.join("\n    "));
});

check("each kind of secret is caught", function () {
  var samples = [
    ["Supabase secret key", j("sb_", "secret_", LETRAS)],
    ["Stripe live secret key", j("sk_", "live_", LETRAS)],
    ["Stripe test secret key", j("sk_", "test_", LETRAS)],
    ["Stripe restricted key", j("rk_", "live_", LETRAS)],
    ["Stripe webhook secret", j("wh", "sec_", LETRAS)],
    ["AWS access key", j("AK", "IA", "ABCDEFGHIJKLMNOP")],
    ["GitHub token", j("gh", "p_", LETRAS, "abcdefgh")],
    ["Google API key", j("AI", "za", LETRAS, "abcdefgh")],
    ["private key", j("-----BEGIN ", "RSA PRIVATE KEY-----")],
    ["JWT", j("eyJ", "hbGciOiJIUzI1NiJ9xx", ".", "eyJ", "yb2xlIjoic2VydmljZV9y", ".", LETRAS)],
    ["database URL with password", j("postgres", "://postgres:", "hunter2", "@db.example.com:5432/postgres")],
  ];
  samples.forEach(function (m) {
    var h = rule.revisarTexto("x.js", "const v = '" + m[1] + "';\n");
    if (!h.length) throw new Error(m[0] + " not caught");
  });
});

check("what is safe is not flagged", function () {
  [
    "ROUTERO_SUPABASE_KEY=sb_publishable_" + LETRAS,
    "PGURL=postgres://postgres:CLAVE@localhost:5432",
    "PGURL=postgres://postgres:pruebas@127.0.0.1:5432/db",
    "// postgresql://user:pass@host:port/db",
    "STRIPE_SECRET_KEY (Supabase Edge Function secret)",
    "['sk_live_123'] is refused by the build",
    "service_role never reaches the browser",
  ].forEach(function (t) {
    var h = rule.revisarTexto("x.md", t);
    if (h.length) throw new Error("flagged: " + t + " → " + h.join(", "));
  });
});

check("credential files are refused by name, .env.example is allowed", function () {
  [
    ".env",
    "app/.env",
    ".env.local",
    "venta/.env.production",
    "certs/server.pem",
    "android/release.keystore",
    "a/id_rsa",
  ].forEach(function (f) {
    if (!rule.ARCHIVO_CREDENCIAL.test(f)) throw new Error(f + " not refused");
  });
  [".env.example", "app/.env.example", "docs/env.md", "src/keyboard.js"].forEach(function (f) {
    if (rule.ARCHIVO_CREDENCIAL.test(f)) throw new Error(f + " refused");
  });
});

check("a fake value is only excused in its own file", function () {
  var fake = rule.FALSOS[0];
  if (rule.revisarTexto(fake[0], "x " + fake[1]).length) throw new Error("excused fake flagged in its own file");
  if (!rule.revisarTexto("otro/archivo.js", "x " + fake[1]).length) throw new Error("fake excused in another file");
});

check("a finding names file, line and kind, never the value", function () {
  var value = j("sk_", "live_", LETRAS);
  var h = rule.revisarTexto("x.js", "a\nb\nconst k = '" + value + "';");
  if (!h.length || h[0].indexOf("line 3") !== 0) throw new Error("wrong finding: " + h.join(", "));
  if (h.join(" ").indexOf(LETRAS) !== -1) throw new Error("the value was printed");
});

check(
  "history: a secret committed and then deleted is still found, without its value; a clean history passes",
  function () {
    var fs = require("node:fs"),
      path = require("node:path"),
      cp = require("node:child_process");
    var dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "routero-history-"));
    function git() {
      var r = cp.spawnSync("git", Array.prototype.slice.call(arguments), { cwd: dir, encoding: "utf8" });
      if (r.status !== 0) throw new Error("git " + arguments[0] + ": " + r.stderr);
    }
    function commit(text) {
      fs.writeFileSync(path.join(dir, "config.js"), text);
      git("add", ".");
      git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "x");
    }
    try {
      git("init", "-q");
      commit("const k = process.env.KEY;\n");
      var clean = rule.revisarHistorial(dir);
      if (clean.failures.length || clean.versions !== 1) throw new Error("clean history: " + JSON.stringify(clean));
      commit("const k = '" + j("sk_", "live_", LETRAS) + "';\n");
      commit("const k = process.env.KEY; // moved\n");
      var h = rule.revisarHistorial(dir);
      if (h.versions !== 3 || h.failures.length !== 1) throw new Error("expected 1 finding in 3: " + JSON.stringify(h));
      if (h.failures[0].indexOf("config.js (version ") !== 0 || h.failures[0].indexOf(LETRAS) !== -1)
        throw new Error("wrong finding: " + h.failures[0]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);

console.log("\n" + ok + " ok, " + bad + " failed");
if (bad) process.exitCode = 1;
