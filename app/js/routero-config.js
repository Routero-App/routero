/* Modo Routero (inicio de sesión con usuarios de Supabase). No URL or key lives in the repository: the build writes them from the
   environment variables ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (herramientas/config-entorno.js, app/.env.example).
   Sin url o sin clave el modo queda apagado y la app funciona como siempre (sin inicio de sesión). A value already set before this
   script runs (tests) is respected. Si la sincronización del piloto (LP_SUPABASE) está activa, este modo tampoco se enciende. */
window.ROUTERO = window.ROUTERO === undefined ? null : window.ROUTERO;
