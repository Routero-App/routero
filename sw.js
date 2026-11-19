/* =====================================================================
   sw.js — Service worker: guarda la app en el iPad para usarla sin internet.
   Al publicar una versión nueva, CAMBIE el número de VERSION para que los
   iPads descarguen los archivos nuevos.
   ===================================================================== */
var VERSION = "lapopular-v1.4.0-perfiles";
var ARCHIVOS = [
  "./", "index.html", "manifest.webmanifest", "css/app.css", "css/ajustes.css",
  "js/02-util.js", "js/00-datos-semilla.js", "js/01-almacen.js", "js/05-marca.js", "js/06-permisos.js", "js/recibo.js", "js/10-app.js", "js/11-comunes.js",
  "js/12-impresion.js", "js/13-lista.js", "js/14-asistente.js", "js/20-inicio.js", "js/21-pos.js", "js/22-ventas.js", "js/23-clientes.js", "js/24-catalogo.js",
  "js/25-inventario.js", "js/26-entregas.js", "js/27-pagos.js", "js/28-config.js", "js/29-importar.js", "js/99-arranque.js",
  "js/vendor/supabase.js", "js/supabase-config.js", "js/03-sync.js", "js/routero-config.js", "js/15-login.js", "js/16-perfiles.js", "js/04-sync-entidad.js",
  "iconos/icono-180.png", "iconos/icono-192.png", "iconos/icono-512.png"
];

self.addEventListener("install", function (ev) {
  ev.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(ARCHIVOS); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (ev) {
  ev.waitUntil(caches.keys().then(function (claves) {
    return Promise.all(claves.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

/* Primero la copia guardada (rápido y sin internet); si no está, la red. */
self.addEventListener("fetch", function (ev) {
  if (ev.request.method !== "GET") return;
  var url = new URL(ev.request.url);
  if (url.origin !== location.origin) return;
  var ruta = url.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (!ARCHIVOS.includes(ruta || "./")) return;
  ev.respondWith(caches.match(ev.request, { ignoreSearch: true }).then(function (r) {
    return r || fetch(ev.request).then(function (resp) {
      if (resp && resp.ok) { var copia = resp.clone(); caches.open(VERSION).then(function (c) { c.put(ev.request, copia); }); }
      return resp;
    });
  }).catch(function () { return caches.match("index.html"); }));
});
