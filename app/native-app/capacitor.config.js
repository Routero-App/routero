/* Capacitor configuration. Everything that changes between apps (identifier and name) lives in identity.json.
   Capacitor 8 accepts capacitor.config.js (CommonJS). Docs: https://capacitorjs.com/docs/config */
"use strict";
const identity = require("./identity.json");

/** @type {import('@capacitor/cli').CapacitorConfig} */
module.exports = {
  appId: identity.appId,
  appName: identity.appName,
  // www/ is built by scripts/prepare-web.js from dist/sitio (node build.js). Never edited by hand or committed.
  webDir: "www",
  // No server.url (only for development with live reload; not for production): the app carries its files inside.
  // The default schemes stay: Android https://localhost, iOS capacitor://localhost.
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: "always",
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 0, // the app's own splash screen (index.html) covers the load; this one is removed at once
      launchAutoHide: true,
      backgroundColor: "#12263F",
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#12263F",
    },
  },
};
