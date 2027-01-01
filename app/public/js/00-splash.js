/* The truck door (window.LP.door): the closed roll-up door that covers the start-up and rolls up once there is something to use
   (body.listo, or a login screen that isn't just loading). It stays shut for a moment that the person can see, counted from the first
   frame on screen: in the installed app everything is ready in under 0.2 s and the door left while Android was still opening the app.
   Nothing waits for it: taps and typing go through. A startup error removes it at once and, if nothing at all has been drawn, it leaves
   after 6 s. The login closes it again while a company's first read runs. window.LP_SIN_SPLASH removes it (tests). */
(function () {
  var LP = (window.LP = window.LP || {});
  var MAX = 6000,
    GONE = 1000, // the CSS transition on the way up plus a margin
    SHUT_AT_START = 600,
    SHUT_AGAIN = 450; // coming down (0.35 s) and a beat: a quick answer must not bounce it halfway
  var el = document.getElementById("splash");
  var off = !el || !!window.LP_SIN_SPLASH;
  var spare = off ? null : el.cloneNode(true);
  var starting = !off,
    observer = null,
    tMax = 0,
    tOpen = 0,
    seenAt = 0, // when this door was first on screen; 0 = not yet
    shut = SHUT_AT_START,
    wanted = false;

  function still() {
    return (
      document.documentElement.hasAttribute("data-a11y-movimiento") ||
      !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    );
  }
  function remove(door) {
    if (door.parentNode) door.parentNode.removeChild(door);
  }
  /** Starts counting when the door has really been painted. In a hidden tab that is when the person comes to it. */
  function watch(door) {
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (door !== el) return;
        seenAt = Date.now();
        if (wanted) open();
      });
    });
  }
  /** The observer stays until the door goes: an error can arrive while it is still shut. */
  function started() {
    starting = false;
    if (observer) observer.disconnect();
    clearTimeout(tMax);
  }
  function open() {
    if (!el) return;
    wanted = true;
    if (!seenAt) return;
    clearTimeout(tOpen);
    tOpen = setTimeout(roll, Math.max(0, seenAt + shut - Date.now()));
  }
  /** No rolling: for an error, which has to be read, and for reduced motion. */
  function vanish() {
    started();
    clearTimeout(tOpen);
    if (el) remove(el);
    el = null;
  }
  function roll() {
    if (still()) return vanish();
    started();
    clearTimeout(tOpen);
    if (!el) return;
    var door = el;
    el = null;
    door.classList.add("sp-fuera");
    setTimeout(function () {
      remove(door);
    }, GONE);
  }
  /** Brings the door down over a loading screen. */
  function close() {
    if (off || still()) return;
    if (el) {
      // still shut from the start-up, or about to open: it stays down
      wanted = false;
      clearTimeout(tOpen);
      return;
    }
    var previous = document.getElementById("splash");
    if (previous) remove(previous);
    el = spare.cloneNode(true);
    el.classList.add("sp-fuera");
    document.body.appendChild(el);
    void el.offsetHeight; // the browser has to see it up before it can come down
    el.classList.remove("sp-fuera");
    seenAt = 0;
    shut = SHUT_AGAIN;
    wanted = false;
    watch(el);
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
    var state = (document.body && document.body.className) || "";
    if (/(^|\s)error-arranque(\s|$)/.test(state)) vanish();
    else if (!wanted && (/(^|\s)listo(\s|$)/.test(state) || (document.getElementById("login") && !loading()))) open();
  }
  watch(el);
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
  window.addEventListener("error", vanish);
  window.addEventListener("unhandledrejection", vanish);
})();
