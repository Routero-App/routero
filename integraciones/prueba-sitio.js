"use strict";
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { chromium } = require("playwright");

async function main() {
  const site = resolve(__dirname, "../dist/sitio");
  const mime = { js: "text/javascript", html: "text/html", css: "text/css", png: "image/png", webmanifest: "application/manifest+json" };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const path = join(site, url.pathname === "/" ? "index.html" : url.pathname);
    try {
      const bytes = await readFile(path);
      res.writeHead(200, { "Content-Type": mime[path.split(".").pop()] || "application/octet-stream" }).end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1194, height: 834 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("http://127.0.0.1:" + server.address().port + "/");
    await page.locator("body.listo").waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    for (const section of ["ventas", "clientes", "entregas", "catalogo", "inicio"]) {
      await page.evaluate(section => { location.hash = "#/" + section; }, section);
      await page.locator('body[data-pantalla="' + section + '"]').waitFor();
    }
    await context.setOffline(true);
    await page.reload();
    await page.locator("body.listo").waitFor();
    assert.deepEqual(errors, []);
    console.log("✓ Sitio, pantallas principales y reapertura sin conexión");
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
