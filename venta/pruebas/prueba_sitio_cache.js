"use strict";
// Regresión: HTML nuevo debe pedir otra URL cuando cambian los estilos,
// incluso si el navegador conserva la respuesta anterior durante una hora.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const cp = require("node:child_process");
const root = path.join(__dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "routero-css-cache-"));
try {
  const site = path.join(tmp, "sitio-venta");
  fs.cpSync(path.join(root, "sitio-venta"), site, {
    recursive: true,
    filter: source => !["dist", "capturas-revision"].includes(path.basename(source))
  });
  fs.cpSync(path.join(root, "legal"), path.join(tmp, "legal"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "iconos"));
  for (const file of ["routero.svg", "icono-180.png"])
    fs.copyFileSync(path.join(root, "iconos", file), path.join(tmp, "iconos", file));
  const out = path.join(tmp, "public");
  const build = () => cp.execFileSync(process.execPath, [path.join(site, "build.js"), "--salida", out], { stdio: "pipe" });
  const stylesheet = file => {
    const html = fs.readFileSync(path.join(out, file), "utf8");
    const match = html.match(/<link rel="stylesheet" href="([^"]+)">/);
    assert.ok(match, file);
    return match[1];
  };
  build();
  const oldUrl = stylesheet("index.html");
  assert.match(oldUrl, /^\/css\/sitio\.[a-f0-9]{16}\.css$/);
  const oldCss = fs.readFileSync(path.join(out, oldUrl.slice(1)));
  build();
  assert.equal(stylesheet("index.html"), oldUrl, "el mismo contenido conserva su URL");
  fs.appendFileSync(path.join(site, "css", "sitio.css"), "\n/* próxima publicación */\n");
  build();
  const newUrl = stylesheet("index.html");
  assert.notEqual(newUrl, oldUrl, "el navegador no reutiliza la URL de estilos obsoletos");
  assert.notDeepEqual(fs.readFileSync(path.join(out, newUrl.slice(1))), oldCss);
  assert.deepEqual(fs.readFileSync(path.join(out, newUrl.slice(1))), fs.readFileSync(path.join(site, "css", "sitio.css")));
  for (const file of ["es/index.html", "pricing/index.html", "es/pricing/index.html", "faq/index.html", "es/faq/index.html", "contact/index.html", "es/contact/index.html", "legal/terms/index.html", "es/legal/terms/index.html", "404.html"])
    assert.equal(stylesheet(file), newUrl, file + " usa la misma versión");
  assert.deepEqual(fs.readFileSync(path.join(out, "css/sitio.css")), fs.readFileSync(path.join(out, newUrl.slice(1))), "la ruta antigua sigue disponible");
  console.log("✓ Web: CSS con URL por contenido, estable entre builds e invalidada al cambiar; páginas en/es y 404 actualizadas");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
