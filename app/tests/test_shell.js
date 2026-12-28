/* =====================================================================
   tests/test_shell.js — Integrity of the page skeleton (pure Node)
   The skeleton (src/pages/_document.tsx) loads the runtime's classic scripts IN ORDER (src/shell/scripts.ts). That order is
   part of the contract: each file uses what the previous ones defined. This test fails if:
     - a file in the list doesn't exist in public/, or appears twice;
     - the order stops being the expected one (ORDEN, below: changing it is a decision, not an oversight);
     - the exported page (out/index.html) doesn't load exactly that list, in that order;
     - any script or stylesheet of the page is missing from the service worker's precache (public/sw.js);
     - the exported page carries a <script> with code inside or an inline handler (the CSP doesn't allow them);
     - an unknown route (out/404.html: /login in `npm run dev`) isn't the same app as "/" (Next would put its 404 page, with
       its black background in dark mode, inside the skeleton);
     - `npm run dev` draws Next.js's "N" badge over the app again (next.config.mjs: devIndicators: false).
   Usage: node tests/test_shell.js
   ===================================================================== */
"use strict";
var fs = require("fs"),
  path = require("path"),
  vm = require("vm");
var ROOT = path.join(__dirname, "..");
var PUB = path.join(ROOT, "public");
var readIndex = require("./helper_page").leerIndex; // the page Next renders: app/out/index.html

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
function igual(a, b, m) {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error((m || "") + " expected " + JSON.stringify(b) + ", obtenido " + JSON.stringify(a));
}
function cierto(c, m) {
  if (!c) throw new Error(m || "false condition");
}

/* The expected order. It's a copy, ON PURPOSE, of src/shell/scripts.ts: if someone moves a line there, this test forces them to
   confirm it here. */
var EN_CABECERA_PREFS = "js/02-preferences.js";
var EN_CABECERA = "js/18-accessibility.js";
var TRAS_SPLASH = "js/00-splash.js";
var ORDEN = [
  "js/03-i18n.js",
  "js/i18n/en.js",
  "js/i18n/es.js",
  "js/02-util.js",
  "js/00-seed-data.js",
  "js/00-sample-data.js",
  "js/01-store.js",
  "js/05-brand.js",
  "js/05-customization.js",
  "js/00-template-data.js",
  "js/05-templates.js",
  "js/06-permissions.js",
  "js/07-photos.js",
  "js/08-photo-storage.js",
  "js/09-legal-documents.js",
  "js/09-legal.js",
  "js/receipt.js",
  "js/10-app.js",
  "js/11-common.js",
  "js/11-screen-error.js",
  "js/10-guide.js",
  "js/12-printing.js",
  "js/12-system-printing.js",
  "js/12-direct-printing.js",
  "js/13-list.js",
  "js/20-home.js",
  "js/21-pos.js",
  "js/22-sales.js",
  "js/23-customers.js",
  "js/24-catalog.js",
  "js/25-inventory.js",
  "js/26-deliveries.js",
  "js/27-bases.js",
  "js/27-payments.js",
  "js/28-config.js",
  "js/28-customize.js",
  "js/28-fields.js",
  "js/29-import.js",
  "js/30-reports.js",
  "js/14-wizard.js",
  "js/vendor/supabase.js",
  "js/routero-config.js",
  "js/17-native.js",
  "js/15-password.js",
  "js/15-captcha.js",
  "js/15-guest.js",
  "js/15-login.js",
  "js/16-profiles.js",
  "js/17-local-wipe.js",
  "js/17-account.js",
  "js/18-subscriptions.js",
  "js/19-billing.js",
  "js/04-entity-sync.js",
  "js/99-boot.js",
];

/* The skeleton's list. scripts.ts is TypeScript: esbuild (already installed for the build) strips the types and leaves it as CommonJS.
   Without esbuild the literals are read with a regular expression; for a list of strings it's the same. */
function readList() {
  var font = fs.readFileSync(path.join(ROOT, "src", "shell", "scripts.ts"), "utf8");
  var esbuild = null;
  try {
    esbuild = require("esbuild");
  } catch (e) {
    /* no esbuild */
  }
  if (esbuild) {
    var module = { exports: {} };
    vm.runInNewContext(esbuild.transformSync(font, { loader: "ts", format: "cjs" }).code, {
      module: module,
      exports: module.exports,
    });
    return module.exports;
  }
  var one = function (name) {
    return (new RegExp("export const " + name + '[^=]*=\\s*"([^"]+)"').exec(font) || [])[1];
  };
  var block = /export const SCRIPTS[^=]*=\s*\[([\s\S]*?)\]/.exec(font);
  return {
    PREFERENCES_SCRIPT: one("PREFERENCES_SCRIPT"),
    ACCESSIBILITY_SCRIPT: one("ACCESSIBILITY_SCRIPT"),
    SPLASH_SCRIPT: one("SPLASH_SCRIPT"),
    SCRIPTS: block
      ? (block[1].match(/"[^"]+"/g) || []).map(function (s) {
          return s.slice(1, -1);
        })
      : [],
  };
}

var list = readList();
var all = [list.PREFERENCES_SCRIPT, list.ACCESSIBILITY_SCRIPT, list.SPLASH_SCRIPT].concat(list.SCRIPTS);
var page = readIndex();

check("the shell list has the 57 expected scripts, in the expected order", function () {
  igual(list.PREFERENCES_SCRIPT, EN_CABECERA_PREFS, "first head script:");
  igual(list.ACCESSIBILITY_SCRIPT, EN_CABECERA, "head script:");
  igual(list.SPLASH_SCRIPT, TRAS_SPLASH, "script del splash:");
  igual(Array.from(list.SCRIPTS), ORDEN, "orden de carga:");
  igual(all.length, 57);
});

check("no script is repeated", function () {
  igual(
    all.filter(function (s, i) {
      return all.indexOf(s) !== i;
    }),
    []
  );
});

check("all scripts exist in public/", function () {
  igual(
    all.filter(function (s) {
      return !fs.existsSync(path.join(PUB, s));
    }),
    []
  );
});

check("the exported page loads exactly that list, in that order", function () {
  var inPage = [];
  page.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g, function (_, src) {
    inPage.push(src);
    return _;
  });
  igual(inPage, all);
  var header = page.slice(0, page.indexOf("</head>"));
  cierto(
    header.indexOf('<script src="' + EN_CABECERA + '">') >= 0,
    EN_CABECERA + " debe ir en <head> (aplica los ajustes antes de pintar)"
  );
  cierto(
    header.indexOf('<script src="' + EN_CABECERA_PREFS + '">') >= 0 &&
      header.indexOf('<script src="' + EN_CABECERA_PREFS + '">') < header.indexOf('<script src="' + EN_CABECERA + '">'),
    EN_CABECERA_PREFS + " debe ir en <head> antes de la accesibilidad (lee los ajustes de la pestaña)"
  );
  igual((header.match(/<script\b/g) || []).length, 2, "scripts en <head>:");
  cierto(
    page.indexOf('<script src="' + TRAS_SPLASH + '">') > page.indexOf('id="splash"'),
    TRAS_SPLASH + " debe ir después del marcado del splash"
  );
});

check("the exported page carries no inline scripts or handlers (CSP: script-src 'self')", function () {
  igual((page.match(/<script\b(?![^>]*\bsrc=)/gi) || []).length, 0, "<script> sin src:");
  igual(
    (page.match(/<script\b[^>]*\bsrc="[^"]+"[^>]*>(?!<\/script>)/gi) || []).length,
    0,
    "<script src> con contenido:"
  );
  igual(
    /<script\b[^>]*\b(type|async|defer)\b/i.test(page),
    false,
    "type/async/defer would change the execution order:"
  );
  igual(
    /<[a-z][^>]*\son[a-z]+\s*=\s*["']/i.test(page.replace(/<style\b[\s\S]*?<\/style>/gi, "")),
    false,
    "manejadores on…=:"
  );
  igual(/<script\b[^>]*\bsrc="(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(page), false, "scripts de otro servidor:");
  igual(/_next\//.test(page), false, "the page must not request anything from Next:");
});

check('an unknown route (e.g. /login) opens the same app as "/", without Next\'s 404 page', function () {
  var index = readIndex(); // also builds out/ if needed
  var p404 = fs.readFileSync(path.join(ROOT, "out", "404.html"), "utf8");
  cierto(!/could not be found|prefers-color-scheme/i.test(p404), "out/404.html carries Next's 404 page");
  cierto(p404 === index, "out/404.html must be identical to out/index.html (src/pages/404.tsx)");
});

check("npm run dev does not draw the Next.js N badge over the app (devIndicators: false)", function () {
  var conf = fs.readFileSync(path.join(ROOT, "next.config.mjs"), "utf8").replace(/\/\/.*$/gm, "");
  cierto(/\bdevIndicators:\s*false\b/.test(conf), "next.config.mjs debe tener devIndicators: false");
});

check("the service worker precaches all of the page's scripts and stylesheets", function () {
  var sw = fs.readFileSync(path.join(PUB, "sw.js"), "utf8");
  var block = /var ARCHIVOS = (\[[\s\S]*?\]);/.exec(sw);
  cierto(block, "sw.js: ARCHIVOS not found");
  var preload = vm.runInNewContext("(" + block[1] + ")");
  var sheets = [];
  page.replace(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g, function (_, href) {
    sheets.push(href);
    return _;
  });
  igual(sheets.length, 5, "stylesheets in the page:");
  igual(
    all.concat(sheets).filter(function (f) {
      return preload.indexOf(f) < 0;
    }),
    [],
    "missing from ARCHIVOS in sw.js:"
  );
  igual(
    preload.filter(function (f) {
      return f !== "./" && f !== "index.html" && !fs.existsSync(path.join(PUB, f));
    }),
    [],
    "sw.js precarga archivos que no existen:"
  );
  igual(
    preload.filter(function (f, i) {
      return preload.indexOf(f) !== i;
    }),
    [],
    "repetidos en ARCHIVOS:"
  );
});

check("the service worker does not keep the pre-Routero photo route (a single cache path)", function () {
  var sw = fs.readFileSync(path.join(PUB, "sw.js"), "utf8");
  cierto(!/fotos-referencia|datos-empresas|CACHE_FOTOS|RUTA_FOTO/.test(sw), "sw.js still has the old photo route");
});

console.log("\n" + ok + " ✓, " + bad + " ✗");
process.exit(bad ? 1 : 0);
