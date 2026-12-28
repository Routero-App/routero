/* =====================================================================
   sw.js — Service worker: keeps the app on the iPad to use it without internet.
   When publishing a new version, CHANGE the VERSION number so the
   iPads download the new files.
   ===================================================================== */
var VERSION = "routero-v1.10.1-ui";
var ARCHIVOS = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/app.css",
  "css/settings.css",
  "css/legal.css",
  "css/accessibility.css",
  "js/02-preferences.js",
  "js/18-accessibility.js",
  "js/00-splash.js",
  "js/09-legal-documents.js",
  "js/09-legal.js",
  "js/18-subscriptions.js",
  "js/19-billing.js",
  "css/billing.css",
  "legal/terminos.html",
  "legal/privacidad.html",
  "legal/cookies.html",
  "legal/reembolsos.html",
  "legal/eliminar-cuenta.html",
  "legal/eliminar-cuenta.js",
  "js/02-util.js",
  "js/03-i18n.js",
  "js/i18n/en.js",
  "js/i18n/es.js",
  "js/00-seed-data.js",
  "js/00-sample-data.js",
  "js/01-store.js",
  "js/05-brand.js",
  "js/05-customization.js",
  "js/00-template-data.js",
  "js/05-templates.js",
  "js/06-permissions.js",
  "js/07-photos.js",
  "js/08-photo-storage.js",
  "js/receipt.js",
  "js/10-app.js",
  "js/11-common.js",
  "js/11-screen-error.js",
  "js/10-guide.js",
  "js/12-printing.js",
  "js/12-system-printing.js",
  "js/12-direct-printing.js",
  "js/13-list.js",
  "js/14-wizard.js",
  "js/20-home.js",
  "js/21-pos.js",
  "js/22-sales.js",
  "js/23-customers.js",
  "js/24-catalog.js",
  "js/25-inventory.js",
  "js/26-deliveries.js",
  "js/27-bases.js",
  "js/27-payments.js",
  "js/28-config.js",
  "js/28-customize.js",
  "js/28-fields.js",
  "js/29-import.js",
  "js/99-boot.js",
  "js/vendor/supabase.js",
  "js/routero-config.js",
  "js/15-password.js",
  "js/15-captcha.js",
  "js/15-guest.js",
  "js/15-login.js",
  "js/17-native.js",
  "js/16-profiles.js",
  "js/17-account.js",
  "js/17-local-wipe.js",
  "js/04-entity-sync.js",
  "js/30-reports.js",
  "iconos/icono-180.png",
  "iconos/icono-192.png",
  "iconos/icono-512.png",
  "iconos/icono-maskable-512.png",
];

// The suffix keeps updates independent of the base version.
VERSION += "-plantillas-v1-seg2"; // seg1: CSV without formulas (security review Nov 23); seg2: splash in a separate file (content security policy)
VERSION += "-entrega-evidencia-v1-crear1"; // crear1: ?crear=1 opens Create account (sales website)
VERSION += "-reportes1"; // reportes1: pantalla Reports (js/30-reports.js)
VERSION += "-impresion-sistema1"; // system printing (js/12-system-printing.js)
VERSION += "-textos-ingles1"; // English UI text fixes
VERSION += "-dispositivo1"; // "device" instead of "iPad", backup warning only when not synced
VERSION += "-campos1"; // custom fields for customers and products (js/28-fields.js)
VERSION += "-importar1"; // CSV import: templates, row errors, update mode, batches, undo (js/29-import.js)
VERSION += "-pendientes1"; // custom fields: only defined field ids are sent, CSV quote fix, "1,234" by language, undo clears the import result card
VERSION += "-pendientes2"; // custom fields: pending personalization uploads before value ops; rejected custom-field ops retried (max 3) after definitions change
VERSION += "-customer-field-search1"; // Search visible customer custom-field values
VERSION += "-seg3"; // seg3 (2nd security review Nov 23): perfiles:editar note, sample texts, legal documents without city or zip code
VERSION += "-legal4"; // legal draft 4: Cloudflare replaces Netlify as hosting provider in privacy and cookie notice
VERSION += "-singoogle"; // Nov 25: Google Sheets module and sheet-orders permission no longer offered outside the pilot
VERSION += "-sinfotos1"; // Dec 4: the pre-Routero reference-photo cache path is gone
VERSION += "-ayuda-contextual2"; // Dec 5: contextual ? help, opt-in tours, safe network-first SW
VERSION += "-arreglos-discord1"; // Dec 11: tester fixes (no owner panel screen, sales filter, General public, void payment)
VERSION += "-clave1"; // Dec 17: new-password field with live strength feedback (js/15-password.js)
VERSION += "-sw-aviso1"; // Dec 7: a new version never reloads the page by itself; a persistent toast offers Reload
VERSION += "-impresion-directa1"; // js/12-direct-printing.js
VERSION += "-captcha1"; // Dec 9: optional Cloudflare Turnstile on sign-in, sign-up, password reset and resend (js/15-captcha.js)

self.addEventListener("install", function (ev) {
  ev.waitUntil(
    caches
      .open(VERSION)
      .then(function (c) {
        return Promise.all(
          ARCHIVOS.map(function (route) {
            return fetch(route, { cache: "reload" })
              .then(function (resp) {
                if (!resp || !resp.ok) return;
                var ct = (resp.headers && resp.headers.get("content-type")) || "";
                if (/\.(js|css)$/i.test(route) && /text\/html/i.test(ct)) return;
                return c.put(route, resp);
              })
              .catch(function () {});
          })
        );
      })
      .then(function () {
        return self.skipWaiting();
      })
  );
});

self.addEventListener("activate", function (ev) {
  ev.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (k) {
              return k !== VERSION; // every other cache goes, including the old photo one
            })
            .map(function (k) {
              return caches.delete(k);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
  );
});

/* Network first (always up to date when there's a connection); if it fails or answers a temporary error, the cached copy. */
self.addEventListener("fetch", function (ev) {
  if (ev.request.method !== "GET") return;
  var url = new URL(ev.request.url);
  if (url.origin !== location.origin) return;
  var route = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!ARCHIVOS.includes(route || "./")) return;
  var isNavigation = ev.request.mode === "navigate" || route === "" || route === "index.html";
  var isCodeAsset = /\.(js|css)$/i.test(route);
  function fromCache() {
    return caches.match(ev.request, { ignoreSearch: true }).then(function (r) {
      if (r) return r;
      if (isNavigation)
        return caches.match("./").then(function (d) {
          return d || caches.match("index.html");
        });
      return undefined;
    });
  }
  ev.respondWith(
    fetch(ev.request, { cache: "no-cache" })
      .then(function (resp) {
        var ct = (resp && resp.headers && resp.headers.get("content-type")) || "";
        var valid = !!(resp && resp.ok && (!isCodeAsset || !/text\/html/i.test(ct)));
        if (valid) {
          var copy = resp.clone();
          caches.open(VERSION).then(function (c) {
            c.put(ev.request, copy);
          });
          return resp;
        }
        return fromCache().then(function (r) {
          return r || resp;
        });
      })
      .catch(function () {
        return fromCache().then(function (r) {
          return r || new Response("", { status: 503, statusText: "Offline" });
        });
      })
  );
});
