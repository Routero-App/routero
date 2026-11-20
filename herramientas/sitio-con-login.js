/* Solo para la publicación en Netlify: enciende el inicio de sesión de Routero
   (proyecto routero-pruebas, js/routero-config.js) y apaga la sincronización del piloto.
   Mientras los documentos legales sigan en borrador, el registro omite las casillas
   (el servidor no exige aceptación hasta que legal_vigencia.habilitado sea true).
   Las pruebas y el archivo de una sola página (dist/index.html) no cambian. */
"use strict";
const fs = require("fs"), path = require("path");
const destino = path.join(__dirname, "..", "dist", "sitio", "js", "supabase-config.js");
if (!fs.existsSync(destino)) { console.error("Falta " + destino + ": corra antes node build.js"); process.exit(1); }
fs.writeFileSync(destino, "/* Sitio con inicio de sesión de Routero: sin sincronización del piloto. */\nwindow.LP_SUPABASE = null;\nwindow.LP_SIN_LEGAL = true;\n");
console.log("Sitio con inicio de sesión: " + destino);
