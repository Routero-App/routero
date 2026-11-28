/* The HTML shell of the Routero app (was app/index.html).
   The app itself is unchanged: plain-JavaScript classic scripts in public/js/ that share the global LP and draw every screen into
   this shell. Next.js renders the shell to a static page (output: "export"); the page ships no React runtime
   (src/pages/index.jsx: unstable_runtimeJS = false), so the browser gets the same HTML and the same scripts, in the same order.
   No inline <script>: the strict Content-Security-Policy (herramientas/cabeceras.js) only allows script files. */
import { Html, Head, Main, NextScript } from "next/document";
import { ESTILO_SPLASH, SPLASH, CARGANDO, APP } from "../shell/marcado";
import { SCRIPT_ACCESIBILIDAD, SCRIPT_SPLASH, SCRIPTS } from "../shell/scripts";

/* `npm run dev` only: the Supabase project from app/.env (or ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY in the shell), so local
   development signs in to Supabase like the published site. Same text and same checks that build.js writes into
   js/sync/supabase-config.js and js/sync/routero-config.js (herramientas/config-entorno.js refuses secret keys); it runs before those files,
   which respect a value already set. Never in `next build` / the static export: NODE_ENV is then "production", the published page
   keeps no inline script and its strict CSP is untouched. No app/.env → nothing is added and the app stays local, as before. */
function configDesarrollo() {
  if (process.env.NODE_ENV !== "development") return null;
  const entorno = require("../../herramientas/config-entorno.js");
  const raiz = process.cwd(); // next dev runs in app/
  const cfg = entorno.configRoutero({ raiz: raiz, publicar: false, usarArchivo: true });
  return cfg ? entorno.textoConfigPiloto(cfg, raiz) + entorno.textoConfigRoutero(cfg) : null;
}

export default function Documento() {
  const scriptDesarrollo = configDesarrollo();
  return (
    <Html lang="en">
      <Head>
        {/* charset and viewport: src/pages/_app.jsx (next/head), so Next does not add a second viewport */}
        <meta name="format-detection" content="telephone=no" />
        <meta name="theme-color" content="#12263F" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Routero" />
        <title data-i18n="idx.titulo">Routero · Sales Hola</title>
        <link rel="manifest" href="manifest.webmanifest" />
        <link rel="icon" type="image/png" href="iconos/icono-192.png" />
        <link rel="apple-touch-icon" href="iconos/icono-180.png" />
        {/* Per-user accessibility: first, to apply saved settings before painting (no flicker) */}
        <script src={SCRIPT_ACCESIBILIDAD}></script>
        {/* Splash screen (Routero): painted before the scripts. Pure CSS/SVG. */}
        <style dangerouslySetInnerHTML={{ __html: ESTILO_SPLASH }} />
        <link rel="stylesheet" href="css/app.css" />
        <link rel="stylesheet" href="css/ajustes.css" />
        <link rel="stylesheet" href="css/facturacion.css" />
        <link rel="stylesheet" href="css/legal.css" />
        <link rel="stylesheet" href="css/accesibilidad.css" />
      </Head>
      <body>
        {/* Splash screen with the Routero logo (removed by js/arranque/splash.js) */}
        <div id="splash" role="presentation" dangerouslySetInnerHTML={{ __html: SPLASH }} />
        <script src={SCRIPT_SPLASH}></script>

        {/* Screen while data loads */}
        <div id="cargando" className="cargando" dangerouslySetInnerHTML={{ __html: CARGANDO }} />

        {/* Sidebar / drawer, header, content area, footer and bottom bar: filled in by the scripts */}
        <div id="app" className="app" dangerouslySetInnerHTML={{ __html: APP }} />

        <div id="capa-modales"></div>
        <div id="toasts" className="toasts" aria-live="polite" aria-atomic="false" aria-relevant="additions"></div>
        <noscript>This app needs JavaScript enabled.</noscript>

        {scriptDesarrollo && <script dangerouslySetInnerHTML={{ __html: scriptDesarrollo }} />}
        {SCRIPTS.map((src) => <script key={src} src={src}></script>)}
        {/* Required by Next.js; with unstable_runtimeJS = false they render an empty <div id="__next"> and no scripts */}
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
