#!/usr/bin/env node
/* prepare-web.js — Builds Routero's web app and copies it to native-app/www (Capacitor's webDir).
   Usage (from app/native-app/):  npm run web
        node scripts/prepare-web.js [--sin-build] [--produccion]

   Steps (the same as the Cloudflare Pages build, see herramientas/build-pages.js; without _headers, which isn't used inside the app):
     1) node build.js with ROUTERO_PUBLICO=1  → compiled dist/sitio/, with Routero sign-in turned on. Needs
                                              ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (environment or app/.env) and fails
                                              clearly without them; refuses a non-neutral seed. (with ROUTERO_COMERCIAL=1 if
                                              --produccion: stops if the legal documents are still drafts)
     2) copies dist/sitio → native-app/www, WITHOUT sw.js (inside the app the files already travel in the package; a service worker
                                                       would only duplicate the copy and keep old versions cached)
   The seed in the app source is always the neutral one (the tests' invented catalog lives in tests/test-data/ and is never built).
   With --produccion it also checks that the copy carries no customer records and no La Popular data. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const APP = path.join(__dirname, "..");
const ROOT = path.join(APP, "..");
const SITE = path.join(ROOT, "dist", "sitio");
const WWW = path.join(APP, "www");
const args = process.argv.slice(2);
const production = args.includes("--produccion");

function run(cmd, argv, env) {
  const r = cp.spawnSync(cmd, argv, { cwd: ROOT, stdio: "inherit", env: Object.assign({}, process.env, env || {}) });
  if (r.status !== 0) {
    console.error("✗ failed: " + cmd + " " + argv.join(" "));
    process.exit(r.status || 1);
  }
}

if (!args.includes("--sin-build")) {
  // ROUTERO_PUBLICO=1: the app that goes to the stores doesn't carry datos-empresas/ (photos of real companies, S-12)
  run(
    process.execPath,
    ["build.js"],
    Object.assign({ ROUTERO_PUBLICO: "1" }, production ? { ROUTERO_COMERCIAL: "1" } : {})
  );
}
if (!fs.existsSync(path.join(SITE, "index.html"))) {
  console.error("✗ dist/sitio/index.html is missing: run node build.js (with ROUTERO_PUBLICO=1)");
  process.exit(1);
}

if (production) {
  // Production's sign-in refuses every request without a CAPTCHA token: a build without the site key could not sign anyone in
  if (!require(path.join(ROOT, "herramientas", "env-config.js")).captchaActivo()) {
    console.error("✗ ROUTERO_TURNSTILE_SITEKEY is missing: nobody could sign in from the app against production");
    process.exit(1);
  }
  // The compiled bundles (the seed travels inside js/app.<hash>.js) must not carry customer records or La Popular data
  for (const f of fs.readdirSync(path.join(SITE, "js")).filter((n) => /\.js$/.test(n))) {
    const t = fs.readFileSync(path.join(SITE, "js", f), "utf8");
    const ids = (t.match(/["']?id["']?\s*:\s*["']CL-[0-9]+["']/g) || []).filter((x) => !/CL-0000/.test(x));
    if (ids.length) {
      console.error(
        "✗ js/" + f + " lleva " + ids.length + " customer records: the published seed must be the neutral one"
      );
      process.exit(1);
    }
    if (/thepopulardistributor|phillybevtax|La Popular Distribuidora|Distribuidora La Popular/i.test(t)) {
      console.error("✗ js/" + f + " carries La Popular data");
      process.exit(1);
    }
  }
}

const { conCSP: withCSP } = require("./csp-meta.js");

fs.rmSync(WWW, { recursive: true, force: true });
let n = 0;
(function copy(origin, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const e of fs.readdirSync(origin, { withFileTypes: true })) {
    const o = path.join(origin, e.name),
      d = path.join(target, e.name);
    if (e.isDirectory()) {
      // native/ is the page our website serves to the app, never a copy inside it
      if (origin === SITE && (e.name === "datos-empresas" || e.name === "native")) continue;
      copy(o, d);
    } // S-12: not even if dist/sitio comes from a local build
    else if (e.name !== "sw.js" && e.name !== ".nojekyll") {
      if (/\.html$/i.test(e.name)) fs.writeFileSync(d, withCSP(fs.readFileSync(o, "utf8")));
      else fs.copyFileSync(o, d);
      n++;
    }
  }
})(SITE, WWW);
console.log("✓ native-app/www ready: " + n + " files (without sw.js)");
