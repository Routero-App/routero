/* Routero mode (sign-in with Supabase users). No URL or key lives in the repository: the build writes them from the
   environment variables ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY (herramientas/env-config.js, .env.example at the repository root).
   Without a url or a key the mode stays off and the app works as always (without sign-in). A value already set before this
   script runs (tests) is respected. */
window.ROUTERO = window.ROUTERO === undefined ? null : window.ROUTERO;
