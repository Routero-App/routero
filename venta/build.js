#!/usr/bin/env node
"use strict";
/* Builds Routero's sales website: static HTML/CSS, NO JavaScript in the browser. Generated with Next.js (output: "export").
   Usage: node build.js [--salida folder]      (default: dist)        node build.js --dev   (preview with `next dev`)
   1. `next build` (src/pages/ + src/site/: React components written in TypeScript, no HTML in strings) writes out/.
   2. This script turns out/ into the published folder: rebuilds each page (with nothing from Next) and checks it's identical to what react-dom/server writes,
      minifies HTML and CSS (minify.js: only whitespace and comments), writes the hashed CSS, sitemap, robots, _headers and copies public/ (fonts, images).
   Reads the legal documents (legal/) and the icons shared with the web app (public/iconos/) from ../app.
   Optional environment variables: APP_URL, SITE_URL, BUY_URL (override config.json). Next's own files (_next/, etc.) are NOT published. */
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { minCSS, minHTML } = require("./minify.js");

const here = __dirname;
const root = path.join(here, "..", "app"); // shared with the web app: legal/ (documents and config.json) and public/iconos/
const arg = (n) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : null;
};
const output = path.resolve(arg("--salida") || process.env.SALIDA_VENTA || path.join(here, "dist"));
const next = path.join(here, "node_modules", "next", "dist", "bin", "next");

function runNext(args, extra) {
  if (!fs.existsSync(next)) {
    // Cloudflare runs `node herramientas/build-pages.js venta`, which does not install venta's dependencies
    console.log("→ npm ci (venta)");
    const r = cp.spawnSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["ci", "--prefix", here, "--no-audit", "--no-fund"],
      {
        cwd: path.dirname(here),
        stdio: "inherit",
      }
    );
    if (r.status !== 0) throw new Error("npm ci failed in venta/");
  }
  return cp.spawnSync(process.execPath, [next, ...args], {
    cwd: here,
    stdio: "inherit",
    env: Object.assign({}, process.env, { NEXT_TELEMETRY_DISABLED: "1", VENTA_RAIZ: here }, extra),
  });
}
const copy = (de, a) => {
  fs.mkdirSync(path.dirname(a), { recursive: true });
  fs.copyFileSync(de, a);
};

/* ---- preview: shared icons (ignored by git) + next dev ---- */
if (process.argv.includes("--dev")) {
  copy(path.join(root, "public", "iconos", "routero-small.svg"), path.join(here, "public", "img", "routero-small.svg"));
  copy(path.join(root, "public", "iconos", "icono-180.png"), path.join(here, "public", "img", "apple-touch-icon.png"));
  copy(path.join(here, "public", "img", "favicon.ico"), path.join(here, "public", "favicon.ico"));
  process.exit(
    runNext(["dev", ...process.argv.slice(process.argv.indexOf("--dev") + 1)], { VENTA_DEV: "1" }).status || 0
  );
}

/* ---- 1. next build ---- */
const out = path.join(here, "out");
const references = path.join(here, ".next", "referencia"); // src/site/render.tsx writes each page's reference here during `next build`
fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(references, { recursive: true, force: true });
// --webpack: also works when node_modules is a symlink (the tests build copies of venta/ that way); Turbopack refuses symlinks outside the project
const r = runNext(["build", "--webpack"]);
if (r.status !== 0) throw new Error("next build failed");
// The page list, urls and stylesheet come from plain TypeScript that Node loads natively (src/site/data.ts, no JSX); the pages themselves are
// written by Next (the React components in src/site/).
process.env.VENTA_RAIZ = here;
const { loadData: load, LANGUAGES, routeFor: route } = require("./src/site/data.ts");
const { fillWrapper: complete } = require("./src/site/wrapper.ts");
const g = load();
const cssMin = minCSS(g.css.toString("utf8"));

/* ---- 2. out/ -> carpeta publicada ---- */
const write = (rel, content) => {
  const f = path.join(output, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, /\.html$/.test(rel) ? minHTML(String(content)) : content);
};
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

// Next writes <!DOCTYPE html><html lang><head>…</head><body class>…</body></html> on one line. Take the <html> element, drop what Next
// appends after it (_document.tsx does not render <Main/>: an empty <div id="__next"> and the text "undefined") and add what React cannot
// write (the doctype and the email_off comments: src/site/wrapper.ts).
function reconstruir(file) {
  const raw = fs.readFileSync(path.join(out, file), "utf8");
  const m = /^<!DOCTYPE html>(<html [\s\S]*<\/html>)(?:<div id="__next"><\/div>)?(?:undefined)?$/.exec(raw);
  if (!m) throw new Error("Next wrote " + file + " with an unexpected structure");
  const page = complete(m[1]);
  // no JavaScript, no Next markup, one charset and one viewport (React writes the attribute as charSet; HTML does not care about the case)
  if (/<script|__next|<noscript|_next\//i.test(page)) throw new Error(file + ": contains scripts or Next markers");
  if ((page.match(/<meta charset=/gi) || []).length !== 1 || (page.match(/<meta name="viewport"/g) || []).length !== 1)
    throw new Error(file + ": charset/viewport duplicado");
  return page;
}
// Next's page must be exactly what react-dom/server writes for the same components (the reference left by getStaticProps).
function publish(page, target) {
  const file = page.url.slice(1) + "index.html";
  const reference = path.join(references, file);
  if (!fs.existsSync(reference))
    throw new Error("Missing the reference of " + page.url + " (did getStaticProps not run?)");
  const html = reconstruir(file);
  if (html !== fs.readFileSync(reference, "utf8"))
    throw new Error("The Next page does not match react-dom/server's: " + page.url);
  write(target, html);
}
for (const page of g.paginas) publish(page, page.url.slice(1) + "index.html");
publish(g.noEncontrada, "404.html");

/* sitemap with language alternates, robots and headers */
const base = g.config.SITE_URL.replace(/\/$/, "");
const keys = [...new Set(g.urls.map((u) => u[0]))];
write(
  "sitemap.xml",
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    keys
      .map((c) =>
        LANGUAGES.map(
          (l) =>
            "  <url><loc>" +
            base +
            route(l, c) +
            "</loc>" +
            LANGUAGES.map(
              (a) => '<xhtml:link rel="alternate" hreflang="' + a + '" href="' + base + route(a, c) + '"/>'
            ).join("") +
            '<xhtml:link rel="alternate" hreflang="x-default" href="' +
            base +
            route("en", c) +
            '"/></url>'
        ).join("\n")
      )
      .join("\n") +
    "\n</urlset>\n"
);
write("robots.txt", "User-agent: *\nAllow: /\n\nSitemap: " + base + "/sitemap.xml\n");
const csp =
  "default-src 'none'; script-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
  "base-uri 'none'; form-action mailto:; frame-ancestors 'none'; upgrade-insecure-requests";
write(
  "_headers",
  "/*\n  Content-Security-Policy: " +
    csp +
    "\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n" +
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()\n  Cross-Origin-Opener-Policy: same-origin\n  Strict-Transport-Security: max-age=31536000\n\n" +
    "/css/sitio.css\n  Cache-Control: public, max-age=3600\n\n/css/sitio.*.css\n  Cache-Control: public, max-age=31536000, immutable\n\n/fonts/*\n  Cache-Control: public, max-age=31536000, immutable\n\n/img/*\n  Cache-Control: public, max-age=86400\n"
);

/* recursos */
// Keep the previous path for pages opened before this release.
write("css/sitio.css", cssMin);
write(g.cssArchivo, cssMin);
for (const folder of ["fonts", "img"])
  for (const f of fs.readdirSync(path.join(here, "public", folder)))
    if (folder === "fonts" ? /\.(woff2|txt)$/.test(f) : f !== "routero-small.svg" && f !== "apple-touch-icon.png")
      copy(path.join(here, "public", folder, f), path.join(output, folder, f));
copy(path.join(root, "public", "iconos", "routero-small.svg"), path.join(output, "img", "routero-small.svg"));
copy(path.join(root, "public", "iconos", "icono-180.png"), path.join(output, "img", "apple-touch-icon.png"));
copy(path.join(here, "public", "img", "favicon.ico"), path.join(output, "favicon.ico"));

console.log(
  "Sales website ready in " +
    path.relative(process.cwd(), output) +
    " (" +
    g.total +
    " pages, APP_URL=" +
    g.config.APP_URL +
    ", SITE_URL=" +
    g.config.SITE_URL +
    (g.publicado ? "" : "; legal documents in draft: noindex") +
    ")"
);
