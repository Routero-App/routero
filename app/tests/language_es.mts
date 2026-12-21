/* The browser tests check Spanish texts (the usual ones). The app starts in English by default, so every context declares
   window.LP_IDIOMA_INICIAL="es" (test hook in js/03-i18n.js, like LP_SIN_SW): it only applies while the device has not picked a language
   (so e2e_language.mts and any test that changes language don't clash). localStorage is NOT written from the init script: that access
   while a reloaded document starts made Chromium return empty storage in ~25 % of reloads (the session was lost and body.listo never
   came). Usage: await ctx.addInitScript(LANGUAGE_ES + "window.LP_SIN_SW = true;") */
export const LANGUAGE_ES = 'window.LP_IDIOMA_INICIAL = "es";';
