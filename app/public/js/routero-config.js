/* Modo Routero (inicio de sesión con usuarios de Supabase). No URL or key lives in the repository: the build writes them from the
   environment variables ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (herramientas/config-entorno.js, .env.example at the repository root).
   Sin url o sin clave el modo queda apagado y la app funciona como siempre (sin inicio de sesión). A value already set before this
   script runs (tests) is respected. */
window.ROUTERO = window.ROUTERO === undefined ? null : window.ROUTERO;
