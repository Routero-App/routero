/* Controla la pantalla de arranque: se va con desvanecido cuando la app arrancó (body.listo) o muestra el login
   Y pasó la duración de la animación; nunca más de 6 s; nunca tapa un error de arranque. window.LP_SIN_SPLASH la quita (pruebas). */
(function () {
  var el = document.getElementById("splash");
  if (!el) return;
  if (window.LP_SIN_SPLASH) {
    el.parentNode.removeChild(el);
    return;
  }
  var still = false;
  try {
    still =
      (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ||
      document.documentElement.hasAttribute("data-a11y-movimiento");
  } catch (e) {
    /* nada */
  }
  var MIN = still ? 350 : 1500,
    MAX = 6000,
    t0 = Date.now(),
    end = false,
    observer = null,
    tMin = 0,
    tMax = 0;
  function leave() {
    if (end) return;
    end = true;
    if (observer) observer.disconnect();
    clearTimeout(tMin);
    clearTimeout(tMax);
    el.className += " sp-fuera";
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 450);
  }
  function ready() {
    var b = document.body,
      c = (b && b.className) || "";
    return /(^|\s)(listo|error-arranque)(\s|$)/.test(c) || !!document.getElementById("login");
  }
  /* Event-driven: the page's own DOM changes (body class, the login appearing) trigger the check; two single deadlines cover the
     minimum duration and the 6 s limit. */
  function review() {
    if (end) return;
    var t = Date.now() - t0;
    if (
      (document.body && /(^|\s)error-arranque(\s|$)/.test(document.body.className)) ||
      t >= MAX ||
      (t >= MIN && ready())
    )
      leave();
  }
  if (typeof MutationObserver === "function") {
    observer = new MutationObserver(review);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
      childList: true,
      subtree: true,
    });
  }
  tMin = setTimeout(review, MIN);
  tMax = setTimeout(review, MAX);
  window.addEventListener("error", leave);
  window.addEventListener("unhandledrejection", leave);
})();
