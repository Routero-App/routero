/* Para lo que se publica (Cloudflare Pages vía herramientas/build-pages.js y la app nativa): enciende el inicio de sesión de Routero
   (proyecto routero-pruebas, js/routero-config.js) y apaga la sincronización del piloto.
   Mientras legal/config.json no tenga "aceptacionServidor": true, el registro omite las casillas (el servidor no exige
   aceptación hasta que legal_vigencia.habilitado sea true). Se enciende DESPUÉS de correr legal/activar-legales.sql
   (herramientas/sql-activar-legales.js): antes, el servidor no conoce los documentos y rechazaría la aceptación.
   Las pruebas y el archivo de una sola página (dist/index.html) no cambian. */
"use strict";
const fs = require("fs"), path = require("path");
const legal = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "legal", "config.json"), "utf8"));
const sinLegal = !(legal.publicado && legal.aceptacionServidor === true);
const destino = path.join(__dirname, "..", "dist", "sitio", "js", "supabase-config.js");
if (!fs.existsSync(destino)) { console.error("Falta " + destino + ": corra antes node build.js"); process.exit(1); }
fs.writeFileSync(destino, "/* Sitio con inicio de sesión de Routero: sin sincronización del piloto. */\nwindow.LP_SUPABASE = null;\nwindow.LP_SIN_LEGAL = " + sinLegal + ";\n");
console.log("Sitio con inicio de sesión: " + destino + (sinLegal ? " (casillas legales omitidas)" : " (aceptación legal exigida)"));
