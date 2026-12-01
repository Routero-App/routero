/* =====================================================================
   sw.js — Service worker: guarda la app en el iPad para usarla sin internet.
   Al publicar una versión nueva, CAMBIE el número de VERSION para que los
   iPads descarguen los archivos nuevos.
   ===================================================================== */
var VERSION = "routero-v1.10.0-facturacion";
/* Las fotos de referencia (datos-empresas/<empresa>/fotos/) NO se precargan: se guardan al vuelo, la primera vez que se piden (cache-first). */
var CACHE_FOTOS = "fotos-referencia-v1";
var RUTA_FOTO = /\/datos-empresas\/[a-z0-9-]+\/fotos\/[A-Za-z0-9._-]+\.(?:webp|jpe?g|png)$/;
var ARCHIVOS = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/app.css",
  "css/ajustes.css",
  "css/legal.css",
  "css/accesibilidad.css",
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
  "js/12-impresion.js",
  "js/12-impresion-sistema.js",
  "js/13-lista.js",
  "js/14-asistente.js",
  "js/20-inicio.js",
  "js/20-panel.js",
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
  "js/29-traer-piloto.js",
  "js/99-arranque.js",
  "js/vendor/supabase.js",
  "js/supabase-config.js",
  "js/03-sync.js",
  "js/routero-config.js",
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

self.addEventListener("install", function (ev) {
  ev.waitUntil(
    caches
      .open(VERSION)
      .then(function (c) {
        return c.addAll(ARCHIVOS);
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
              return k !== VERSION && k !== CACHE_FOTOS;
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

/* Primero la copia guardada (rápido y sin internet); si no está, la red. */
self.addEventListener("fetch", function (ev) {
  if (ev.request.method !== "GET") return;
  var url = new URL(ev.request.url);
  if (url.origin !== location.origin) return;
  if (RUTA_FOTO.test(url.pathname)) {
    // foto de referencia: primero la copia guardada; si no, la red y se guarda
    ev.respondWith(
      caches.open(CACHE_FOTOS).then(function (c) {
        return c.match(ev.request).then(function (r) {
          return (
            r ||
            fetch(ev.request).then(function (resp) {
              if (resp && resp.ok) c.put(ev.request, resp.clone());
              return resp;
            })
          );
        });
      })
    );
    return;
  }
  var ruta = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!ARCHIVOS.includes(ruta || "./")) return;
  ev.respondWith(
    caches
      .match(ev.request, { ignoreSearch: true })
      .then(function (r) {
        return (
          r ||
          fetch(ev.request).then(function (resp) {
            if (resp && resp.ok) {
              var copia = resp.clone();
              caches.open(VERSION).then(function (c) {
                c.put(ev.request, copia);
              });
            }
            return resp;
          })
        );
      })
      .catch(function () {
        return caches.match("index.html");
      })
  );
});
