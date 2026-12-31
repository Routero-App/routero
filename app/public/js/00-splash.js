/* The truck door (window.LP.door): the closed roll-up door that covers the start-up and rolls up once there is something to use
   (body.listo, or a login screen that isn't just loading). It never waits for its own animation, never covers a startup error and, if nothing at all has been drawn, leaves
   after 6 s. The login closes it again while a company's first read runs. window.LP_SIN_SPLASH removes it (tests). */
(function () {
  var LP = (window.LP = window.LP || {});
  var MAX = 6000,
    GONE = 450; // the CSS transition plus a margin
  var el = document.getElementById("splash");
  var off = !el || !!window.LP_SIN_SPLASH;
  var spare = off ? null : el.cloneNode(true);
  var starting = !off,
    observer = null,
    tMax = 0;

  function still() {
    return (
      document.documentElement.hasAttribute("data-a11y-movimiento") ||
      !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    );
  }
  function remove(door) {
    if (door.parentNode) door.parentNode.removeChild(door);
  }
  function open() {
    starting = false;
    if (observer) observer.disconnect();
    clearTimeout(tMax);
    if (!el) return;
    var door = el;
    el = null;
    door.classList.add("sp-fuera");
    setTimeout(function () {
      remove(door);
    }, GONE);
  }
  /** Brings the door down over a loading screen. Data that arrives while it is still coming down turns it around: nobody waits for it. */
  function close() {
    if (off || el || still()) return;
    var previous = document.getElementById("splash");
    if (previous) remove(previous);
    el = spare.cloneNode(true);
    el.classList.add("sp-fuera");
    document.body.appendChild(el);
    void el.offsetHeight; // the browser has to see it up before it can come down
    el.classList.remove("sp-fuera");
  }
  /** Writes on the door what the screen under it is saying (the door is hidden from assistive technology; that screen isn't). */
  function say(text) {
    if (el) el.querySelector(".sp-linea").textContent = text;
  }
  LP.door = { close: close, say: say, open: open };

  if (off) {
    if (el) remove(el);
    el = null;
    return;
  }
  /** The login is drawn but only loading: the door stays, and an answer or an error opens it. */
  function loading() {
    var login = document.getElementById("login");
    return !!login && login.hasAttribute("data-abriendo");
  }
  function review() {
    if (!starting) return;
    if (
      /(^|\s)(listo|error-arranque)(\s|$)/.test((document.body && document.body.className) || "") ||
      (document.getElementById("login") && !loading())
    )
      open();
  }
  observer = new MutationObserver(review);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-abriendo"],
    childList: true,
    subtree: true,
  });
  tMax = setTimeout(function () {
    if (!loading()) open();
  }, MAX);
  window.addEventListener("error", open);
  window.addEventListener("unhandledrejection", open);
})();
