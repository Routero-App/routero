#!/usr/bin/env node
/* generate-resources.js — Crea las imágenes FUENTE de íconos y pantalla de arranque (native-app/assets/*.png) a partir del logo
   del repositorio (public/iconos/routero.svg) y, si se pide, las convierte a todos los tamaños de Android e iOS con @capacitor/assets.
   Uso (desde native-app/):
     node scripts/generate-resources.js            solo las imágenes fuente (assets/)
     node scripts/generate-resources.js --nativo   además corre `capacitor-assets generate` sobre android/ e ios/ (deben existir)
   Funciona sin internet (sharp viene con @capacitor/assets). Los PNG de assets/ SÍ se suben al repositorio. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const sharp = require("sharp");

const APP = path.join(__dirname, "..");
const SVG = path.join(APP, "..", "public", "iconos", "routero.svg");
const OUT = path.join(APP, "assets");
const font = fs.readFileSync(SVG, "utf8");
const LIGHT_BACKGROUND = "#F7FCF9",
  DARK_BACKGROUND = "#12263F"; // claro: tono medio del degradado del logo · oscuro: theme_color del manifest

const square = (s) => s.replace('rx="140"', 'rx="0"');
// Solo el dibujo (sin el fondo), reducido hacia el centro para que quepa en la zona segura del ícono adaptable de Android (66 %)
function soloArte(s, scale) {
  const withoutBackground = s.replace(/<rect id="r-bg"[^>]*\/>/, "");
  return withoutBackground
    .replace(
      '<g id="r-arte" transform="translate(-10,0)">',
      '<g transform="translate(360 360) scale(' +
        scale +
        ') translate(-360 -360)"><g id="r-arte" transform="translate(-10,0)">'
    )
    .replace("<!--/ARTE-->", "</g><!--/ARTE-->");
}
const backgroundOnly = (s) =>
  s
    .replace(/<rect id="r-bg"[^>]*\/>/, '<rect width="720" height="720" fill="url(#r-fondo)"/>')
    .replace(/<!--ARTE-->[\s\S]*<!--\/ARTE-->/, "");

async function svgAPng(svg, side, output, options) {
  let img = sharp(Buffer.from(svg), { density: 384 }).resize(side, side);
  if (options && options.sinTransparencia) img = img.flatten({ background: LIGHT_BACKGROUND });
  await img.png().toFile(path.join(OUT, output));
}
async function splash(logoSvg, background, output) {
  const L = 2732,
    logo = await sharp(Buffer.from(logoSvg), { density: 384 }).resize(820, 820).png().toBuffer();
  await sharp({ create: { width: L, height: L, channels: 4, background: background } })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(path.join(OUT, output));
}

(async function () {
  if (!/<!--ARTE-->/.test(font) || !/id="r-bg"/.test(font))
    throw new Error("public/iconos/routero.svg ya no tiene las marcas ARTE / r-bg que usa este script");
  fs.mkdirSync(OUT, { recursive: true });
  await svgAPng(square(font), 1024, "icon-only.png", { sinTransparencia: true }); // iOS: cuadrado, sin transparencia
  await svgAPng(soloArte(square(font), 0.66), 1024, "icon-foreground.png"); // Android adaptable: primer plano
  await svgAPng(backgroundOnly(font), 1024, "icon-background.png", { sinTransparencia: true }); // Android adaptable: fondo
  await splash(font, LIGHT_BACKGROUND, "splash.png");
  await splash(font, DARK_BACKGROUND, "splash-dark.png");
  console.log("✓ assets/ listo: icon-only, icon-foreground, icon-background, splash, splash-dark");
  if (process.argv.includes("--nativo")) {
    const bin = path.join(APP, "node_modules", ".bin", "capacitor-assets");
    const r = cp.spawnSync(
      bin,
      [
        "generate",
        "--android",
        "--ios",
        "--iconBackgroundColor",
        LIGHT_BACKGROUND,
        "--iconBackgroundColorDark",
        DARK_BACKGROUND,
        "--splashBackgroundColor",
        LIGHT_BACKGROUND,
        "--splashBackgroundColorDark",
        DARK_BACKGROUND,
      ],
      { cwd: APP, stdio: "inherit" }
    );
    if (r.status !== 0) process.exit(r.status || 1);
  }
})().catch((e) => {
  console.error("✗ " + e.message);
  process.exit(1);
});
