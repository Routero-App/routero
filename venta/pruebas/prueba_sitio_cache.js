"use strict";
// Regresión: HTML nuevo debe pedir otra URL cuando cambian los estilos,
// incluso si el navegador conserva la respuesta anterior durante una hora.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const root = path.join(__dirname, ".."); // venta/
const app = path.join(root, "..", "app"); // legal documents and icons shared with the web app
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "routero-css-cache-"));
try {
  const site = path.join(tmp, "venta");
  fs.cpSync(root, site, {
    recursive: true,
    filter: (source) =>
      !["dist", "capturas-revision", "pruebas", "node_modules", ".next", "out"].includes(path.basename(source)),
  });
  fs.cpSync(path.join(app, "legal"), path.join(tmp, "app", "legal"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "app", "public", "iconos"), { recursive: true });
  fs.symlinkSync(
    path.join(root, "node_modules"),
    path.join(site, "node_modules"),
    process.platform === "win32" ? "junction" : "dir"
  ); // Next.js, shared with the real venta/
  for (const file of ["routero.svg", "icono-180.png"])
    fs.copyFileSync(path.join(app, "public", "iconos", file), path.join(tmp, "app", "public", "iconos", file));
  const out = path.join(tmp, "public");
  const build = () =>
    cp.execFileSync(process.execPath, [path.join(site, "build.js"), "--salida", out], { stdio: "pipe" });
  const stylesheet = (file) => {
    const html = fs.readFileSync(path.join(out, file), "utf8");
    const match = html.match(/<link rel="stylesheet" href="([^"]+)"\/?>/);
    assert.ok(match, file);
    return match[1];
  };
  build();
  const oldUrl = stylesheet("index.html");
  assert.match(oldUrl, /^\/css\/sitio\.[a-f0-9]{16}\.css$/);
  const oldCss = fs.readFileSync(path.join(out, oldUrl.slice(1)));
  build();
  assert.equal(stylesheet("index.html"), oldUrl, "el mismo contenido conserva su URL");
  // (a real rule, not a comment: the published CSS is minified, so a comment alone no longer changes the served bytes)
  fs.appendFileSync(
    path.join(site, "public", "css", "sitio.css"),
    "\n/* próxima publicación */\n.proxima-publicacion { color: red; }\n"
  );
  build();
  const newUrl = stylesheet("index.html");
  assert.notEqual(newUrl, oldUrl, "el navegador no reutiliza la URL de estilos obsoletos");
  assert.notDeepEqual(fs.readFileSync(path.join(out, newUrl.slice(1))), oldCss);
  // the served file is the minified source (minificar.js), byte for byte
  assert.equal(
    fs.readFileSync(path.join(out, newUrl.slice(1)), "utf8"),
    require("../minificar.js").minCSS(fs.readFileSync(path.join(site, "public", "css", "sitio.css"), "utf8"))
  );
  for (const file of [
    "es/index.html",
    "pricing/index.html",
    "es/pricing/index.html",
    "faq/index.html",
    "es/faq/index.html",
    "contact/index.html",
    "es/contact/index.html",
    "legal/terms/index.html",
    "es/legal/terms/index.html",
    "404.html",
  ])
    assert.equal(stylesheet(file), newUrl, file + " usa la misma versión");
  assert.deepEqual(
    fs.readFileSync(path.join(out, "css/sitio.css")),
    fs.readFileSync(path.join(out, newUrl.slice(1))),
    "la ruta antigua sigue disponible"
  );
  console.log(
    "✓ Web: CSS con URL por contenido, estable entre builds e invalidada al cambiar; páginas en/es y 404 actualizadas"
  );
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
