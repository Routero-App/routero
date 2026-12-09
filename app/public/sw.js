/* =====================================================================
   sw.js — Service worker: guarda la app en el iPad para usarla sin internet.
   Al publicar una versión nueva, CAMBIE el número de VERSION para que los
   iPads descarguen los archivos nuevos.
   ===================================================================== */
var VERSION = "routero-v1.10.1-ui";
var ARCHIVOS = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/app.css",
  "css/ajustes.css",
  "css/legal.css",
  "css/accesibilidad.css",
  "js/02-preferencias.js",
  "js/18-accesibilidad.js",
  "js/00-splash.js",
  "js/09-legal-documentos.js",
  "js/09-legal.js",
  "js/18-suscripciones.js",
  "js/19-facturacion.js",
  "css/facturacion.css",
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
  "js/00-datos-semilla.js",
  "js/00-datos-ejemplo.js",
  "js/01-almacen.js",
  "js/05-marca.js",
  "js/05-personalizar.js",
  "js/00-plantillas-datos.js",
  "js/05-plantillas.js",
  "js/06-permisos.js",
  "js/07-fotos.js",
  "js/08-fotos-storage.js",
  "js/recibo.js",
  "js/10-app.js",
  "js/11-comunes.js",
  "js/10-guia.js",
  "js/12-impresion.js",
  "js/12-impresion-sistema.js",
  "js/13-lista.js",
  "js/14-asistente.js",
  "js/20-inicio.js",
  "js/21-pos.js",
  "js/22-ventas.js",
  "js/23-clientes.js",
  "js/24-catalogo.js",
  "js/25-inventario.js",
  "js/26-entregas.js",
  "js/27-bases.js",
  "js/27-pagos.js",
  "js/28-config.js",
  "js/28-personalizar.js",
  "js/28-campos.js",
  "js/29-importar.js",
  "js/99-arranque.js",
  "js/vendor/supabase.js",
  "js/routero-config.js",
  "js/15-clave.js",
  "js/15-captcha.js",
  "js/15-login.js",
  "js/17-nativo.js",
  "js/16-perfiles.js",
  "js/17-cuenta.js",
  "js/17-borrado-local.js",
  "js/04-sync-entidad.js",
  "js/30-reportes.js",
  "iconos/icono-180.png",
  "iconos/icono-192.png",
  "iconos/icono-512.png",
  "iconos/icono-maskable-512.png",
];

// El sufijo conserva las actualizaciones independientes de la versión base.
VERSION += "-plantillas-v1-seg2"; // seg1: CSV sin fórmulas (revisión de seguridad 23 nov); seg2: splash en archivo aparte (política de seguridad de contenido)
VERSION += "-entrega-evidencia-v1-crear1"; // crear1: ?crear=1 abre Crear cuenta (web de venta)
VERSION += "-reportes1"; // reportes1: pantalla Reports (js/30-reportes.js)
VERSION += "-impresion-sistema1"; // system printing (js/12-impresion-sistema.js)
VERSION += "-textos-ingles1"; // English UI text fixes
VERSION += "-dispositivo1"; // "device" instead of "iPad", backup warning only when not synced
VERSION += "-campos1"; // custom fields for customers and products (js/28-campos.js)
VERSION += "-importar1"; // CSV import: templates, row errors, update mode, batches, undo (js/29-importar.js)
VERSION += "-pendientes1"; // custom fields: only defined field ids are sent, CSV quote fix, "1,234" by language, undo clears the import result card
VERSION += "-pendientes2"; // custom fields: pending personalization uploads before value ops; rejected custom-field ops retried (max 3) after definitions change
VERSION += "-customer-field-search1"; // Search visible customer custom-field values
VERSION += "-seg3"; // seg3 (2.ª revisión de seguridad 23 nov): nota de perfiles:editar, textos de ejemplo, documentos legales sin ciudad ni código postal
VERSION += "-legal4"; // legal draft 4: Cloudflare replaces Netlify as hosting provider in privacy and cookie notice
VERSION += "-singoogle"; // Nov 25: Google Sheets module and sheet-orders permission no longer offered outside the pilot
VERSION += "-sinfotos1"; // Dec 4: the pre-Routero reference-photo cache path is gone
VERSION += "-ayuda-contextual2"; // Dec 5: contextual ? help, opt-in tours, safe network-first SW
VERSION += "-arreglos-discord1"; // Dec 11: tester fixes (no owner panel screen, sales filter, General public, void payment)
VERSION += "-clave1"; // Dec 17: new-password field with live strength feedback (js/15-clave.js)
VERSION += "-sw-aviso1"; // Dec 7: a new version never reloads the page by itself; a persistent toast offers Reload
VERSION += "-captcha1"; // Dec 9: optional Cloudflare Turnstile on sign-in, sign-up, password reset and resend (js/15-captcha.js)

self.addEventListener("install", function (ev) {
  ev.waitUntil(
    caches
      .open(VERSION)
      .then(function (c) {
        return Promise.all(
          ARCHIVOS.map(function (ruta) {
            return fetch(ruta, { cache: "reload" })
              .then(function (resp) {
                if (!resp || !resp.ok) return;
                var ct = (resp.headers && resp.headers.get("content-type")) || "";
                if (/\.(js|css)$/i.test(ruta) && /text\/html/i.test(ct)) return;
                return c.put(ruta, resp);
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
      .then(function (claves) {
        return Promise.all(
          claves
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

/* Primero la red (siempre actualizado cuando hay conexión); si falla o responde error temporal, la copia guardada. */
self.addEventListener("fetch", function (ev) {
  if (ev.request.method !== "GET") return;
  var url = new URL(ev.request.url);
  if (url.origin !== location.origin) return;
  var ruta = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!ARCHIVOS.includes(ruta || "./")) return;
  var esNavegacion = ev.request.mode === "navigate" || ruta === "" || ruta === "index.html";
  var esActivoCodigo = /\.(js|css)$/i.test(ruta);
  function desdeCache() {
    return caches.match(ev.request, { ignoreSearch: true }).then(function (r) {
      if (r) return r;
      if (esNavegacion)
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
        var valida = !!(resp && resp.ok && (!esActivoCodigo || !/text\/html/i.test(ct)));
        if (valida) {
          var copia = resp.clone();
          caches.open(VERSION).then(function (c) {
            c.put(ev.request, copia);
          });
          return resp;
        }
        return desdeCache().then(function (r) {
          return r || resp;
        });
      })
      .catch(function () {
        return desdeCache().then(function (r) {
          return r || new Response("", { status: 503, statusText: "Offline" });
        });
      })
  );
});
