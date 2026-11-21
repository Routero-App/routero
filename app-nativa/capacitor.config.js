/* Configuración de Capacitor. Todo lo que cambia entre apps (identificador y nombre) vive en identidad.json.
   Capacitor 8 acepta capacitor.config.js (CommonJS). Doc: https://capacitorjs.com/docs/config */
"use strict";
const identidad = require("./identidad.json");

/** @type {import('@capacitor/cli').CapacitorConfig} */
module.exports = {
  appId: identidad.appId,
  appName: identidad.appName,
  // www/ lo arma scripts/preparar-web.js a partir de dist/sitio (node build.js). No se edita a mano ni se sube al repositorio.
  webDir: "www",
  // Sin server.url (solo para desarrollo con recarga en vivo; no es para producción): la app lleva sus archivos dentro.
  // Se dejan los esquemas por omisión: Android https://localhost, iOS capacitor://localhost.
  android: {
    allowMixedContent: false
  },
  ios: {
    contentInset: "always",
    limitsNavigationsToAppBoundDomains: false
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0,       // la pantalla de arranque propia de la app (index.html) tapa la carga; esta se quita al instante
      launchAutoHide: true,
      backgroundColor: "#12263F"
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#12263F"
    }
  }
};
