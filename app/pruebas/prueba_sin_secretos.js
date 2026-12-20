/* =====================================================================
   pruebas/prueba_sin_secretos.js — The no-secrets rule (AGENTS.md, rule 4), enforced in CI.
   1. The whole repository passes herramientas/verificar-sin-secretos.js: no credential file in git and no secret-looking value.
   2. The detector itself: it catches each kind of secret (the samples are built at run time, so this file holds none), it does
      NOT flag what is safe (publishable keys, localhost database URLs, placeholders, .env.example), a fake value is only
      excused in the file it is listed for, and a finding never prints the value.
   Use: node pruebas/prueba_sin_secretos.js
   ===================================================================== */
"use strict";
var regla = require("../herramientas/verificar-sin-secretos.js");

var ok = 0,
  mal = 0;
function prueba(nombre, f) {
  try {
    f();
    ok++;
    console.log("✓ " + nombre);
  } catch (e) {
    mal++;
    console.log("✗ " + nombre + " → " + e.message);
  }
}
function j() {
  return Array.prototype.join.call(arguments, "");
}
var LETRAS = "aB3dE5gH7jK9mN1pQ2rS4tU6vW8xY0z";

prueba("the repository follows the rule", function () {
  var fallas = regla.verificar();
  if (fallas.length) throw new Error(fallas.length + " finding(s):\n    " + fallas.join("\n    "));
});

prueba("each kind of secret is caught", function () {
  var muestras = [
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
  muestras.forEach(function (m) {
    var h = regla.revisarTexto("x.js", "const v = '" + m[1] + "';\n");
    if (!h.length) throw new Error(m[0] + " not caught");
  });
});

prueba("what is safe is not flagged", function () {
  [
    "ROUTERO_SUPABASE_KEY=sb_publishable_" + LETRAS,
    "PGURL=postgres://postgres:CLAVE@localhost:5432",
    "PGURL=postgres://postgres:pruebas@127.0.0.1:5432/db",
    "// postgresql://user:pass@host:port/db",
    "STRIPE_SECRET_KEY (Supabase Edge Function secret)",
    "['sk_live_123'] is refused by the build",
    "service_role never reaches the browser",
  ].forEach(function (t) {
    var h = regla.revisarTexto("x.md", t);
    if (h.length) throw new Error("flagged: " + t + " → " + h.join(", "));
  });
});

prueba("credential files are refused by name, .env.example is allowed", function () {
  [
    ".env",
    "app/.env",
    ".env.local",
    "venta/.env.production",
    "certs/server.pem",
    "android/release.keystore",
    "a/id_rsa",
  ].forEach(function (f) {
    if (!regla.ARCHIVO_CREDENCIAL.test(f)) throw new Error(f + " not refused");
  });
  [".env.example", "app/.env.example", "docs/env.md", "src/keyboard.js"].forEach(function (f) {
    if (regla.ARCHIVO_CREDENCIAL.test(f)) throw new Error(f + " refused");
  });
});

prueba("a fake value is only excused in its own file", function () {
  var falso = regla.FALSOS[0];
  if (regla.revisarTexto(falso[0], "x " + falso[1]).length) throw new Error("excused fake flagged in its own file");
  if (!regla.revisarTexto("otro/archivo.js", "x " + falso[1]).length) throw new Error("fake excused in another file");
});

prueba("a finding names file, line and kind, never the value", function () {
  var valor = j("sk_", "live_", LETRAS);
  var h = regla.revisarTexto("x.js", "a\nb\nconst k = '" + valor + "';");
  if (!h.length || h[0].indexOf("line 3") !== 0) throw new Error("wrong finding: " + h.join(", "));
  if (h.join(" ").indexOf(LETRAS) !== -1) throw new Error("the value was printed");
});

console.log("\n" + ok + " ok, " + mal + " failed");
if (mal) process.exitCode = 1;
