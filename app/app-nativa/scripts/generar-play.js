#!/usr/bin/env node
/* generar-play.js — Gráficos de Google Play a partir del logo del repositorio (public/iconos/routero.svg). Sin marcas de terceros.
   Uso (desde app-nativa/):  node scripts/generar-play.js
   Crea assets/play/icon-512.png (512×512, PNG con transparencia en las esquinas) y assets/play/feature-1024x500.png (sin transparencia). */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const APP = path.join(__dirname, "..");
const svg = fs.readFileSync(path.join(APP, "..", "public", "iconos", "routero.svg"));
const OUT = path.join(APP, "assets", "play");
(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  await sharp(svg, { density: 384 }).resize(512, 512).ensureAlpha().png().toFile(path.join(OUT, "icon-512.png"));
  const logo = await sharp(svg, { density: 384 }).resize(300, 300).png().toBuffer();
  const texto = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="300">' +
      '<text x="0" y="120" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="104" fill="#FFFFFF">Routero</text>' +
      '<text x="2" y="180" font-family="Helvetica, Arial, sans-serif" font-size="38" fill="#F0761E">Sales and delivery</text>' +
      '<text x="2" y="228" font-family="Helvetica, Arial, sans-serif" font-size="38" fill="#FFFFFF">for distributors</text></svg>'
  );
  await sharp({ create: { width: 1024, height: 500, channels: 3, background: "#12263F" } })
    .composite([
      { input: logo, left: 90, top: 100 },
      { input: texto, left: 430, top: 100 },
    ])
    .removeAlpha()
    .png()
    .toFile(path.join(OUT, "feature-1024x500.png"));
  const m = await sharp(path.join(OUT, "feature-1024x500.png")).metadata(),
    i = await sharp(path.join(OUT, "icon-512.png")).metadata();
  console.log(
    "✓ assets/play: icon-512 " +
      i.width +
      "×" +
      i.height +
      " alfa=" +
      i.hasAlpha +
      " · feature " +
      m.width +
      "×" +
      m.height +
      " alfa=" +
      m.hasAlpha
  );
})().catch((e) => {
  console.error("✗ " + e.message);
  process.exit(1);
});
