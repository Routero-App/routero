/* =====================================================================
   17-nativo.js — Puente con la app nativa (Capacitor) de Google Play / App Store. LP.nativo
   Solo actúa si la página corre DENTRO de la app (window.Capacitor.isNativePlatform()). En el navegador y en la PWA
   no hace nada: activo=false y los demás módulos siguen igual que siempre.
   - Esquema propio: <appId>:// (el appId lo da la app nativa: App.getInfo().id). Sirve para volver a la app desde
     (a) el enlace del correo de Supabase (recuperar contraseña, confirmar correo) y (b) Star PassPRNT (parámetro back).
   - Cuando la app se abre con una de esas direcciones (appUrlOpen o la dirección de arranque) se traduce a la dirección
     normal de la app y se recarga, para que 15-login.js (#type=recovery) y 12-impresion.js (?lp_doc=…)
     la procesen igual que en la web.
   Ver app-nativa/TIENDAS.md (sección "Enlaces y correo").
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.nativo = (function () {
  "use strict";
  var cap = window.Capacitor;
  var active = !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
  var schema = ""; // se llena al saber el appId (asíncrono); mientras tanto las funciones usan la web

  /** Convierte una dirección recibida por el esquema propio en la dirección interna de la app.
   *  Devuelve { search, hash } o null si no es nuestra. Pura: se prueba en Node. */
  function targetFromUrl(url, esq) {
    url = String(url || "");
    var m = /^([a-z][a-z0-9.+-]*):\/\/([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(url);
    if (!m || (esq && m[1].toLowerCase() !== String(esq).toLowerCase())) return null;
    var route = m[2].replace(/^\/+|\/+$/g, ""),
      search = m[3] || "",
      hash = m[4] || "";
    if (route === "imprimir") return { search: search, hash: "" }; // regreso de Star PassPRNT
    if (route === "auth" || route === "") {
      // correo de Supabase
      if (/(?:^#|&)(?:access_token|type|error)=/.test(hash)) return { search: "", hash: hash };
    }
    return null;
  }

  /** Dirección base para volver a la app desde fuera: <appId>://<ruta>. En la web, la página actual. */
  function backUrl(route) {
    if (active && schema) return schema + "://" + route;
    return null;
  }

  function process(url) {
    var d = targetFromUrl(url, schema);
    if (!d) return;
    try {
      // evita el ciclo: la dirección de arranque sigue siendo la misma tras recargar
      if (sessionStorage.getItem("routero-url-nativa") === url) return;
      sessionStorage.setItem("routero-url-nativa", url);
    } catch (e) {
      /* nada */
    }
    location.replace(location.origin + location.pathname + d.search + d.hash);
    if (d.hash && !d.search)
      setTimeout(function () {
        location.reload();
      }, 0); // cambiar solo el # no recarga
  }

  function start() {
    var App = cap.Plugins && cap.Plugins.App;
    if (!App) return;
    App.getInfo()
      .then(function (i) {
        schema = String((i && i.id) || "");
      })
      .catch(function () {
        /* nada */
      })
      .then(function () {
        App.addListener("appUrlOpen", function (ev) {
          process(ev && ev.url);
        });
        return App.getLaunchUrl ? App.getLaunchUrl() : null;
      })
      .then(function (l) {
        if (l && l.url) process(l.url);
      })
      .catch(function () {
        /* nada */
      });
  }

  /** Dentro de la app los archivos ya viajan en el paquete: un service worker solo guardaría copias viejas. Se quitan. */
  function withoutServiceWorker() {
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations)
        navigator.serviceWorker.getRegistrations().then(function (rs) {
          rs.forEach(function (r) {
            r.unregister();
          });
        });
      if (window.caches && caches.keys)
        caches.keys().then(function (ks) {
          ks.forEach(function (k) {
            if (k !== "fotos-referencia-v1") caches.delete(k);
          });
        });
    } catch (e) {
      /* nada */
    }
  }

  if (active) {
    document.documentElement.classList.add("app-nativa");
    withoutServiceWorker();
    start();
  }

  return {
    activo: active,
    plataforma: active ? cap.getPlatform() : "web",
    destinoDeUrl: targetFromUrl,
    urlVuelta: backUrl,
    get esquema() {
      return schema;
    },
  };
})();
