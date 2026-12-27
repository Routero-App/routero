/* =====================================================================
   17-native.js — Bridge with the native app (Capacitor) on Google Play / App Store. LP.nativo
   Only acts if the page runs INSIDE the app (window.Capacitor.isNativePlatform()). In the browser and in the PWA
   it does nothing: activo=false and the other modules work the same as always.
   - Own scheme: <appId>:// (the appId comes from the native app: App.getInfo().id). Used to return to the app from
     (a) the link in the Supabase email (password recovery, email confirmation) and (b) Star PassPRNT (back parameter).
   - When the app opens with one of those addresses (appUrlOpen or the startup address) it's translated to the app's
     normal address and reloaded, so 15-login.js (#type=recovery) and 12-printing.js (?lp_doc=…)
     process it the same as on the web.
   - Phone features: share a receipt as a picture (Share + Filesystem) and short vibrations (Haptics).
   - What stays on the phone: the sign-in session (localStorage, js/15-login.js) and the last shared receipt, erased as the privacy
     policy says (eraseSaved, eraseReceipts).
   See native-app/STORES.md ("Links and email" section).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.nativo = (function () {
  "use strict";
  var cap = window.Capacitor;
  var active = !!(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
  var schema = ""; // filled once the appId is known (asynchronous); meanwhile the functions use the web

  /** Converts an address received through our own scheme into the app's internal address.
   *  Returns { search, hash } or null if it isn't ours. Pure: tested in Node. */
  function targetFromUrl(url, esq) {
    url = String(url || "");
    var m = /^([a-z][a-z0-9.+-]*):\/\/([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(url);
    if (!m || (esq && m[1].toLowerCase() !== String(esq).toLowerCase())) return null;
    var route = m[2].replace(/^\/+|\/+$/g, ""),
      search = m[3] || "",
      hash = m[4] || "";
    if (route === "imprimir") return { search: search, hash: "" }; // return from Star PassPRNT
    if (route === "auth" || route === "") {
      // Supabase email
      if (/(?:^#|&)(?:access_token|type|error)=/.test(hash)) return { search: "", hash: hash };
    }
    return null;
  }

  /** Base address to come back to the app from outside: <appId>://<path>. On the web, the current page. */
  function backUrl(route) {
    if (active && schema) return schema + "://" + route;
    return null;
  }

  function process(url) {
    var d = targetFromUrl(url, schema);
    if (!d) return;
    try {
      // avoids the loop: the startup address stays the same after reloading
      if (sessionStorage.getItem("routero-url-nativa") === url) return;
      sessionStorage.setItem("routero-url-nativa", url);
    } catch (e) {
      /* nada */
    }
    location.replace(location.origin + location.pathname + d.search + d.hash);
    if (d.hash && !d.search)
      setTimeout(function () {
        location.reload();
      }, 0); // changing only the # doesn't reload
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

  /** Inside the app the files already travel in the package: a service worker would only keep old copies. They're removed. */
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

  function plugin(name) {
    return (active && cap.Plugins && cap.Plugins[name]) || null;
  }

  var RECEIPTS = "recibos"; // folder of the shared pictures, inside the app's temporary folder

  /** A shared receipt can't be erased right after sharing (the app that got it may still be reading it): it goes when the app opens,
   *  before the next share and on sign-out. */
  function eraseReceipts() {
    var F = plugin("Filesystem");
    if (!F) return Promise.resolve();
    // it rejects when nothing was shared yet: the folder doesn't exist
    return F.rmdir({ path: RECEIPTS, directory: "CACHE", recursive: true }).catch(function () {});
  }

  /** Sign-out and account deletion: nothing of this person stays on the phone, even if the server didn't answer. */
  function eraseSaved() {
    if (!active) return Promise.resolve();
    localStorage.clear();
    return eraseReceipts();
  }

  /** Opens the phone's share sheet with a picture (canvas). Resolves also when the person closes the sheet without sharing. */
  function shareImage(canvas, name, title) {
    var file = String(name).replace(/[^A-Za-z0-9_-]+/g, "-") + ".png";
    return eraseReceipts()
      .then(function () {
        return plugin("Filesystem").writeFile({
          path: RECEIPTS + "/" + file,
          data: canvas.toDataURL("image/png").split(",")[1],
          directory: "CACHE",
          recursive: true,
        });
      })
      .then(function (r) {
        return plugin("Share").share({ title: title, files: [r.uri] });
      })
      .catch(function (e) {
        if (!/cancel/i.test(String(e && e.message))) throw e;
      });
  }

  /** Short vibration: "toque" (something was added) or "listo" (a sale or a payment was saved). */
  function vibrate(kind) {
    var H = plugin("Haptics");
    if (!H) return;
    // a phone without vibration rejects: there is nothing to tell the person
    (kind === "listo" ? H.notification({ type: "SUCCESS" }) : H.impact({ style: "LIGHT" })).catch(function () {});
  }

  if (active) {
    document.documentElement.classList.add("native-app");
    withoutServiceWorker();
    eraseReceipts();
    start();
  }

  return {
    activo: active,
    plataforma: active ? cap.getPlatform() : "web",
    destinoDeUrl: targetFromUrl,
    backUrl: backUrl,
    compartirImagen: shareImage,
    vibrar: vibrate,
    borrarGuardado: eraseSaved,
    get esquema() {
      return schema;
    },
  };
})();
