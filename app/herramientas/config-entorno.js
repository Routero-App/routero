"use strict";
/* Build-time client configuration: the Supabase project the app signs in to (Routero login) comes from the environment,
   never from the repository.

     ROUTERO_SUPABASE_URL   https://<project-ref>.supabase.co
     ROUTERO_SUPABASE_KEY   the project's PUBLISHABLE key (sb_publishable_...)
     ROUTERO_TURNSTILE_SITEKEY   optional: the Cloudflare Turnstile SITE key (public) of the widget that protects sign-in, sign-up,
                            password reset and the confirmation e-mail. When set, the app shows the widget and sends its token to
                            Supabase Auth (Authentication → Attack Protection → CAPTCHA, provider Turnstile, with the widget's SECRET key);
                            the CSP then allows https://challenges.cloudflare.com in script-src and frame-src. Only with login on.

   Read from process.env first and, in a publishing build (or with ROUTERO_ENV_FILE=1), from an optional git-ignored app/.env
   (see .env.example at the repository root).
   A publishable key is public by design: whatever the build writes ends up readable in every visitor's browser. Keeping it out
   of the repository keeps the repository clean and lets each environment (test, production, a developer's machine) point at its own
   project; protecting the data is the job of Row Level Security in Supabase, not of hiding this key. Secret keys (sb_secret_...)
   and service_role JWTs bypass RLS and must never reach a browser: they are refused here.

   Modes:
     publishing build (ROUTERO_PUBLICO=1: Cloudflare Pages via herramientas/build-pages.js, the native app via
       app-nativa/scripts/preparar-web.js) → both variables are REQUIRED; the build fails with a clear message otherwise.
     local build (plain `node build.js`) → app/.env is ignored; login is off (window.ROUTERO = null) unless the two variables are
       exported in the shell or ROUTERO_ENV_FILE=1 is set.

   As a module: { leerEntorno, configRoutero, hostSupabase, captchaActivo, textoConfigRoutero, esClaveSecreta }. */
const fs = require("node:fs"),
  path = require("node:path");
const RAIZ = path.join(__dirname, "..");

/* Minimal KEY=VALUE reader for app/.env (comments with #, optional quotes, optional "export "). */
function leerArchivoEnv(f) {
  const r = {};
  if (!fs.existsSync(f)) return r;
  fs.readFileSync(f, "utf8")
    .split(/\r?\n/)
    .forEach(function (linea) {
      const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(linea);
      if (!m || /^\s*#/.test(linea)) return;
      let v = m[2];
      if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
      else v = v.replace(/\s+#.*$/, "");
      r[m[1]] = v;
    });
  return r;
}

/* process.env wins over app/.env. The file is read ONLY by a publishing build (ROUTERO_PUBLICO=1) or when ROUTERO_ENV_FILE=1 asks
   for it: a plain local `node build.js` and the tests must give the same result on every machine, whether or not the developer
   keeps an app/.env. forzarArchivo = true also reads it: `npm run dev` (src/pages/_document.jsx, development only). */
function leerEntorno(raiz, forzarArchivo) {
  const usarArchivo =
    forzarArchivo === true || process.env.ROUTERO_PUBLICO === "1" || process.env.ROUTERO_ENV_FILE === "1";
  const archivo = usarArchivo ? leerArchivoEnv(path.join(raiz || RAIZ, ".env")) : {};
  const v = function (k) {
    return process.env[k] !== undefined && process.env[k] !== "" ? process.env[k] : archivo[k] || "";
  };
  return {
    url: v("ROUTERO_SUPABASE_URL").trim(),
    key: v("ROUTERO_SUPABASE_KEY").trim(),
    captcha: v("ROUTERO_TURNSTILE_SITEKEY").trim(),
    desdeArchivo: Object.keys(archivo).length > 0,
  };
}

/* Secret material that must never be shipped to a browser. */
function esClaveSecreta(k) {
  if (/^sb_secret_/i.test(k) || /service_role/i.test(k)) return true;
  const partes = String(k).split(".");
  if (partes.length === 3 && /^eyJ/.test(partes[0])) {
    try {
      const carga = JSON.parse(Buffer.from(partes[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
      if (carga && carga.role === "service_role") return true;
    } catch (e) {
      /* not a JWT we can read: handled by the publishable-key check */
    }
  }
  return false;
}

/* Cloudflare Turnstile site keys: "0x" + about 22 letters, digits, "-" or "_" (the always-pass test keys start with 1x/2x/3x).
   Secret keys share the prefix but are longer (~35 characters): the length bound keeps a secret key out of window.ROUTERO. */
const SITEKEY_TURNSTILE = /^[0-3]x[0-9A-Za-z_-]{18,26}$/;

/* { url, publishableKey, host, captchaSiteKey } or null (login off). Throws with a clear message when the values are missing in a publishing build,
   when only one of the two is set, or when they look wrong or secret. */
function configRoutero(op) {
  op = op || {};
  const e = leerEntorno(op.raiz, op.usarArchivo);
  const publicar = op.publicar !== undefined ? op.publicar : process.env.ROUTERO_PUBLICO === "1";
  if (!e.url && !e.key) {
    if (publicar)
      throw new Error(
        "ROUTERO_SUPABASE_URL and ROUTERO_SUPABASE_KEY are required for a publishing build (ROUTERO_PUBLICO=1). " +
          "Set them in Cloudflare Pages (Settings → Variables and Secrets) / Codemagic, or in app/.env for a local test (see .env.example at the repository root)."
      );
    return null;
  }
  if (!e.url || !e.key)
    throw new Error(
      "Set both ROUTERO_SUPABASE_URL and ROUTERO_SUPABASE_KEY, or neither (login off). Only " +
        (e.url ? "the URL" : "the key") +
        " is set."
    );
  if (esClaveSecreta(e.key))
    throw new Error(
      "ROUTERO_SUPABASE_KEY looks like a SECRET or service_role key. Only the project's publishable key (sb_publishable_...) may go into the app: a secret key bypasses Row Level Security. Revoke that key in Supabase if it was exposed."
    );
  if (!/^sb_publishable_[A-Za-z0-9_-]{8,}$/.test(e.key))
    throw new Error("ROUTERO_SUPABASE_KEY must be the project's publishable key (sb_publishable_...).");
  const m = /^https:\/\/([a-z0-9-]+\.supabase\.(?:co|in))\/?$/.exec(e.url);
  if (!m) throw new Error("ROUTERO_SUPABASE_URL must be https://<project-ref>.supabase.co (no path): " + e.url);
  if (e.captcha && !SITEKEY_TURNSTILE.test(e.captcha))
    throw new Error(
      "ROUTERO_TURNSTILE_SITEKEY must be a Cloudflare Turnstile SITE key (0x…), never the widget's secret key: " +
        e.captcha.slice(0, 4) +
        "…"
    );
  return { url: "https://" + m[1], publishableKey: e.key, host: m[1], captchaSiteKey: e.captcha || "" };
}

/* Whether the build shows the Turnstile widget (login on and ROUTERO_TURNSTILE_SITEKEY set): the CSP must then allow it. */
function captchaActivo(raiz) {
  try {
    const c = configRoutero({ raiz: raiz, publicar: false });
    return !!(c && c.captchaSiteKey);
  } catch (e) {
    return false;
  }
}

/* Host the CSP must name exactly (connect-src/img-src), or null when no project is configured. */
function hostSupabase(raiz) {
  try {
    const c = configRoutero({ raiz: raiz, publicar: false });
    return c ? c.host : null;
  } catch (e) {
    return null;
  }
}

/* Text that replaces js/routero-config.js in a build (same "respect a value already set" pattern as the source file).
   With login on, LP_SIN_LEGAL follows legal/config.json: until "aceptacionServidor" is true the sign-up form skips the acceptance
   boxes (the server does not require them before legal/activar-legales.sql has run). */
function textoConfigRoutero(cfg, raiz) {
  const valor = cfg
    ? "{ url: " +
      JSON.stringify(cfg.url) +
      ", publishableKey: " +
      JSON.stringify(cfg.publishableKey) +
      (cfg.captchaSiteKey ? ", captchaSiteKey: " + JSON.stringify(cfg.captchaSiteKey) : "") +
      " }"
    : "null";
  return (
    "/* Generated by build.js (herramientas/config-entorno.js) from ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY" +
    (cfg ? "" : ": not set, login off") +
    ". */\n" +
    "window.ROUTERO = window.ROUTERO === undefined ? " +
    valor +
    " : window.ROUTERO;\n" +
    (cfg ? legalTexto(raiz) : "")
  );
}
function legalTexto(raiz) {
  const legal = JSON.parse(fs.readFileSync(path.join(raiz || RAIZ, "legal", "config.json"), "utf8"));
  return "window.LP_SIN_LEGAL = " + !(legal.publicado && legal.aceptacionServidor === true) + ";\n";
}

module.exports = { leerEntorno, configRoutero, hostSupabase, captchaActivo, textoConfigRoutero, esClaveSecreta };

if (require.main === module) {
  try {
    const c = configRoutero();
    console.log(
      c
        ? "✓ Routero login: " +
            c.url +
            " (publishable key " +
            c.publishableKey.slice(0, 18) +
            "…)" +
            (c.captchaSiteKey ? "; Turnstile CAPTCHA on" : "; no CAPTCHA (ROUTERO_TURNSTILE_SITEKEY not set)")
        : "Routero login off (ROUTERO_SUPABASE_URL / ROUTERO_SUPABASE_KEY not set)"
    );
  } catch (e) {
    console.error("✗ " + e.message);
    process.exit(1);
  }
}
