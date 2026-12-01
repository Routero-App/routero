/* The global names shared by the page shell and the classic-script runtime (app/public/js).

   The shell itself never reads them: it only writes the <script> tags, in order (src/shell/scripts.ts). They are declared here so
   that the contract is written down in one place and so that TypeScript knows them when it checks runtime files with JSDoc
   (tsconfig.runtime.json). This file has no imports or exports on purpose: that is what makes its declarations global. */

/** The Supabase project the app talks to. The build writes it from ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY. */
interface ConfigSupabase {
  /** https://<project-ref>.supabase.co */
  url: string;
  /** The project's publishable key (sb_publishable_...). Never a secret or service_role key. */
  publishableKey: string;
}

interface Window {
  /**
   * The single global object of the runtime: LP.util, LP.datos, LP.ui, LP.recibo, LP.pantallas.*, ...
   * `any` on purpose: about 50 scripts add their part to it at load time, in load order. Each module is typed with JSDoc inside its
   * own file as it joins tsconfig.runtime.json; typing the whole object here would mean describing the entire runtime at once.
   */
  LP: any;

  /** Pilot single-company sync. Always null in what this repository builds (public/js/supabase-config.js). */
  LP_SUPABASE: ConfigSupabase | null;
  /** Routero sign-in. null = login off, the app works on the device only (public/js/routero-config.js). */
  ROUTERO: ConfigSupabase | null | undefined;

  /** supabase-js, vendored in public/js/vendor/supabase.js (no CDN: the app works offline and the CSP only allows its own files). */
  supabase?: any;
  /** Present only inside the native app (Capacitor). */
  Capacitor?: any;

  /* Switches read once at start-up. The build sets the first two in the single-file dist/index.html; tests set the rest before
     the scripts run (add_init_script). */
  /** Do not register the service worker. */
  LP_SIN_SW?: boolean;
  /** Reference photos do not travel in this build. */
  LP_SIN_FOTOS?: boolean;
  /** Remove the splash screen at once. */
  LP_SIN_SPLASH?: boolean;
  /** Do not open the first-run assistant. */
  LP_SIN_ASISTENTE?: boolean;
  /** Open the first-run assistant even with the pilot sync on. */
  LP_ASISTENTE?: boolean;
  /** Keep the Routero sign-in off even when it is configured. */
  LP_SIN_LOGIN?: boolean;
  /** The sign-up form skips the legal acceptance boxes (the server does not require them yet). */
  LP_SIN_LEGAL?: boolean;
  /** Language to start in while the device has not chosen one ("en", "es"). */
  LP_IDIOMA_INICIAL?: string;
  /** Seed of the sample-data generator: the same seed gives the same sample data. */
  LP_SEMILLA_EJEMPLO?: number;
}

/** Classic scripts use the global directly: every file starts with `var LP = window.LP = window.LP || {};`. */
declare var LP: any;
