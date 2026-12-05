/* Controla la pantalla de arranque: se va con desvanecido cuando la app arrancó (body.listo) o muestra el login
   Y pasó la duración de la animación; nunca más de 6 s; nunca tapa un error de arranque. window.LP_SIN_SPLASH la quita (pruebas). */
(function () {
  var el = document.getElementById("splash");
  if (!el) return;
  if (window.LP_SIN_SPLASH) {
    el.parentNode.removeChild(el);
    return;
  }
  var quieto = false;
  try {
    quieto =
      (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
      document.documentElement.hasAttribute("data-a11y-movimiento");
  } catch (e) {
    /* nada */
  }
  var MIN = quieto ? 350 : 1500,
    MAX = 6000,
    t0 = Date.now(),
    fin = false,
    observador = null,
    tMin = 0,
    tMax = 0;
  function irse() {
    if (fin) return;
    fin = true;
    if (observador) observador.disconnect();
    clearTimeout(tMin);
    clearTimeout(tMax);
    el.className += " sp-fuera";
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 450);
  }
  function listo() {
    var b = document.body,
      c = (b && b.className) || "";
    return /(^|\s)(listo|error-arranque)(\s|$)/.test(c) || !!document.getElementById("login");
  }
  /* Event-driven: the page's own DOM changes (body class, the login appearing) trigger the check; two single deadlines cover the
     minimum duration and the 6 s limit. */
  function revisar() {
    if (fin) return;
    var t = Date.now() - t0;
    if (
      (document.body && /(^|\s)error-arranque(\s|$)/.test(document.body.className)) ||
      t >= MAX ||
      (t >= MIN && listo())
    )
      irse();
  }
  if (typeof MutationObserver === "function") {
    observador = new MutationObserver(revisar);
    observador.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
      childList: true,
      subtree: true,
    });
  }
  tMin = setTimeout(revisar, MIN);
  tMax = setTimeout(revisar, MAX);
  window.addEventListener("error", irse);
  window.addEventListener("unhandledrejection", irse);
})();
