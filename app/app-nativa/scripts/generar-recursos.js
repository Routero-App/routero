#!/usr/bin/env node
/* generar-recursos.js — Crea las imágenes FUENTE de íconos y pantalla de arranque (app-nativa/assets/*.png) a partir del logo
   del repositorio (public/iconos/routero.svg) y, si se pide, las convierte a todos los tamaños de Android e iOS con @capacitor/assets.
   Uso (desde app-nativa/):
     node scripts/generar-recursos.js            solo las imágenes fuente (assets/)
     node scripts/generar-recursos.js --nativo   además corre `capacitor-assets generate` sobre android/ e ios/ (deben existir)
   Funciona sin internet (sharp viene con @capacitor/assets). Los PNG de assets/ SÍ se suben al repositorio. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const sharp = require("sharp");

const APP = path.join(__dirname, "..");
const SVG = path.join(APP, "..", "public", "iconos", "routero.svg");
const OUT = path.join(APP, "assets");
const fuente = fs.readFileSync(SVG, "utf8");
const FONDO_CLARO = "#F7FCF9",
  FONDO_OSCURO = "#12263F"; // claro: tono medio del degradado del logo · oscuro: theme_color del manifest

const cuadrado = (s) => s.replace('rx="140"', 'rx="0"');
// Solo el dibujo (sin el fondo), reducido hacia el centro para que quepa en la zona segura del ícono adaptable de Android (66 %)
function soloArte(s, escala) {
  const sinFondo = s.replace(/<rect id="r-bg"[^>]*\/>/, "");
  return sinFondo
    .replace(
      '<g id="r-arte" transform="translate(-10,0)">',
      '<g transform="translate(360 360) scale(' +
        escala +
        ') translate(-360 -360)"><g id="r-arte" transform="translate(-10,0)">'
    )
    .replace("<!--/ARTE-->", "</g><!--/ARTE-->");
}
const soloFondo = (s) =>
  s
    .replace(/<rect id="r-bg"[^>]*\/>/, '<rect width="720" height="720" fill="url(#r-fondo)"/>')
    .replace(/<!--ARTE-->[\s\S]*<!--\/ARTE-->/, "");

async function svgAPng(svg, lado, salida, opciones) {
  let img = sharp(Buffer.from(svg), { density: 384 }).resize(lado, lado);
  if (opciones && opciones.sinTransparencia) img = img.flatten({ background: FONDO_CLARO });
  await img.png().toFile(path.join(OUT, salida));
}
async function splash(logoSvg, fondo, salida) {
  const L = 2732,
    logo = await sharp(Buffer.from(logoSvg), { density: 384 }).resize(820, 820).png().toBuffer();
  await sharp({ create: { width: L, height: L, channels: 4, background: fondo } })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(path.join(OUT, salida));
}

(async function () {
  if (!/<!--ARTE-->/.test(fuente) || !/id="r-bg"/.test(fuente))
    throw new Error("public/iconos/routero.svg ya no tiene las marcas ARTE / r-bg que usa este script");
  fs.mkdirSync(OUT, { recursive: true });
  await svgAPng(cuadrado(fuente), 1024, "icon-only.png", { sinTransparencia: true }); // iOS: cuadrado, sin transparencia
  await svgAPng(soloArte(cuadrado(fuente), 0.66), 1024, "icon-foreground.png"); // Android adaptable: primer plano
  await svgAPng(soloFondo(fuente), 1024, "icon-background.png", { sinTransparencia: true }); // Android adaptable: fondo
  await splash(fuente, FONDO_CLARO, "splash.png");
  await splash(fuente, FONDO_OSCURO, "splash-dark.png");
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
        FONDO_CLARO,
        "--iconBackgroundColorDark",
        FONDO_OSCURO,
        "--splashBackgroundColor",
        FONDO_CLARO,
        "--splashBackgroundColorDark",
        FONDO_OSCURO,
      ],
      { cwd: APP, stdio: "inherit" }
    );
    if (r.status !== 0) process.exit(r.status || 1);
  }
})().catch((e) => {
  console.error("✗ " + e.message);
  process.exit(1);
});
