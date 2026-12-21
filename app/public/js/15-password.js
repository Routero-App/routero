/* =====================================================================
   15-password.js — New-password field with live strength feedback (LP.clave)

   One component for every place a password is created: "Create my company" (sign-up) and "Create your new password"
   (reset link). Sign-in keeps a plain current-password field.

   - LP.clave.evaluar(texto, contexto) → { nivel 0–4, motivo, faltan }: a LOCAL estimate. Nothing is logged, stored or sent
     anywhere; the server (Supabase Auth) still decides. Length and words count most; required symbols are worth little.
   - LP.clave.medidor(input, opciones) adds, under the field, four short bars that fill and change colour by level, and one
     line of text: the level ("Weak", "Good"…) and a short tip. Built with DOM nodes; the box has a fixed height, so nothing
     below it moves. Only colours fade (no movement), so reduced motion needs nothing special.
   - The typed password is never changed or cleared by this component.
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.clave = (function () {
  "use strict";
  var MINIMUM = 8; // the current rule (login.5); the server's own setting is what really decides
  var MAX_BYTES = 72; // Supabase Auth refuses longer passwords (bcrypt only reads 72 bytes)

  /* The most used passwords (and their bases once trailing digits/symbols are removed). Short on purpose: it catches the
     obvious, it is not a leaked-password check (that one belongs to the auth provider). */
  var COMMON = (
    "password passw0rd contrasena contraseña clave secreto secret welcome bienvenido letmein iloveyou teamo tequiero " +
    "admin administrator administrador qwerty qwertyuiop asdfgh asdfghjkl zxcvbn zxcvbnm abc abcdef abcdefgh abcd1234 " +
    "monkey dragon master shadow sunshine princess football baseball soccer futbol superman batman trustno1 starwars " +
    "pokemon naruto computer internet routero usuario user login hola holahola amor amormio mariposa tesoro " +
    "chocolate familia mexico colombia argentina españa espana america barcelona realmadrid america123 " +
    "changeme default guest invitado test prueba qazwsx 1q2w3e4r 1qaz2wsx q1w2e3r4 aa123456 iloveu " +
    "123456 1234567 12345678 123456789 1234567890 0123456789 987654321 111111 11111111 000000 00000000 " +
    "121212 123123 123123123 654321 666666 696969 7777777 112233 123321 159753 147258369 password1 password123"
  ).split(" ");
  var COMMON_SET = {};
  COMMON.forEach(function (p) {
    COMMON_SET[p] = true;
  });
  var ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "abcdefghijklmnopqrstuvwxyz", "01234567890"];

  function bytes(t) {
    return typeof TextEncoder === "function"
      ? new TextEncoder().encode(t).length
      : unescape(encodeURIComponent(t)).length;
  }
  function fromLeet(s) {
    return s
      .replace(/[@4]/g, "a")
      .replace(/3/g, "e")
      .replace(/[1!|]/g, "i")
      .replace(/0/g, "o")
      .replace(/[$5]/g, "s")
      .replace(/7/g, "t");
  }
  /** "Password123!" → "password", "Tequiero2024" → "tequiero" */
  function base(s) {
    return s
      .toLowerCase()
      .replace(/[\s\d\W_]+$/g, "")
      .replace(/^[\s\d\W_]+/g, "");
  }
  function isCommon(t) {
    var l = t.toLowerCase(),
      b = base(t);
    if (COMMON_SET[l] || COMMON_SET[l.replace(/\s+/g, "")]) return true;
    if (b && (COMMON_SET[b] || COMMON_SET[fromLeet(b)])) return true;
    return !!COMMON_SET[fromLeet(l)];
  }
  /** Length once repeats ("aaaa"), keyboard/alphabet runs ("1234", "qwer") and a block typed twice are counted as one. */
  function effectiveLength(t) {
    var s = t.toLowerCase(),
      n = 0,
      i = 0;
    while (i < s.length) {
      var j = i + 1;
      // repeated character
      while (j < s.length && s[j] === s[i]) j++;
      if (j - i >= 3) {
        n += 1;
        i = j;
        continue;
      }
      // a run of 3+ along a keyboard row or the alphabet/digits, forwards or backwards
      var length = 0;
      for (var f = 0; f < ROWS.length && length < 3; f++) {
        var row = ROWS[f],
          inv = row.split("").reverse().join(""),
          k = 3;
        while (i + k <= s.length && (row.indexOf(s.slice(i, i + k)) >= 0 || inv.indexOf(s.slice(i, i + k)) >= 0)) k++;
        if (k - 1 >= 3) length = Math.max(length, k - 1);
      }
      if (length >= 3) {
        n += 1;
        i += length;
        continue;
      }
      n += 1;
      i += 1;
    }
    // the same block twice ("perroperro", "abc123abc123") counts once
    var half = s.length / 2;
    if (s.length >= 6 && s.length % 2 === 0 && s.slice(0, half) === s.slice(half)) n = Math.ceil(n / 2);
    return n;
  }
  /** Words of 3+ letters; "MiCasaVerde" counts Casa and Verde. */
  function words(t) {
    return (t.match(/[A-ZÀ-Þ]?[a-zß-ÿ]{2,}|[A-ZÀ-Þ]{3,}/g) || []).filter(function (w) {
      return w.length >= 3;
    }).length;
  }
  /** A well-known password used as a piece of a longer one ("Password!2024xy"). */
  function containsCommon(t) {
    var l = fromLeet(t.toLowerCase());
    return COMMON.some(function (p) {
      return p.length >= 5 && !/^\d+$/.test(p) && l.indexOf(fromLeet(p)) >= 0;
    });
  }
  function classNames(t) {
    return (
      (/[a-zà-ÿ]/.test(t) ? 1 : 0) +
      (/[A-ZÀ-Þ]/.test(t) ? 1 : 0) +
      (/\d/.test(t) ? 1 : 0) +
      (/[^A-Za-zÀ-ÿ\d\s]/.test(t) ? 1 : 0)
    );
  }
  /** Personal words (email name, person's name, company) found inside the password. */
  function esPersonal(t, context) {
    var l = t.toLowerCase();
    return (context || []).some(function (c) {
      return String(c || "")
        .toLowerCase()
        .split(/[\s@._\-+]+/)
        .some(function (p) {
          return p.length >= 4 && l.indexOf(p) >= 0 && l.replace(p, "").replace(/[\W\d_]/g, "").length < 6;
        });
    });
  }

  /**
   * nivel: 0 too short / empty · 1 weak (common, personal or repetitive) · 2 fair · 3 good · 4 strong.
   * motivo: vacia | corta | larga | comun | personal | repetida | regular | buena | fuerte.  faltan: characters missing to the minimum.
   */
  function evaluate(text, context) {
    var t = String(text || "");
    if (!t) return { nivel: 0, motivo: "vacia", faltan: MINIMUM };
    if (t.length < MINIMUM) return { nivel: 0, motivo: "corta", faltan: MINIMUM - t.length };
    if (bytes(t) > MAX_BYTES) return { nivel: 1, motivo: "larga", faltan: 0 };
    if (isCommon(t)) return { nivel: 1, motivo: "comun", faltan: 0 };
    if (esPersonal(t, context)) return { nivel: 1, motivo: "personal", faltan: 0 };
    var ef = effectiveLength(t),
      unique = Object.keys(
        t
          .toLowerCase()
          .split("")
          .reduce(function (a, c) {
            a[c] = 1;
            return a;
          }, {})
      ).length;
    if (ef < MINIMUM || unique < 5) return { nivel: 1, motivo: "repetida", faltan: 0 };
    var w = words(t),
      c = classNames(t),
      commonChunk = containsCommon(t),
      // words are what make a password long and memorable: each one beyond the first adds a little; mixing every kind of
      // character adds less than one extra word would
      points = ef + Math.max(0, w - 1) * 2 + (c >= 3 ? 2 : 0) - (commonChunk ? 6 : 0),
      // what a password manager generates: long, varied, no words to guess
      random = !commonChunk && w <= 1 && c >= 3 && ef >= 14 && unique / t.length >= 0.75;
    if (points >= 22 || random || (w >= 4 && ef >= 16 && !commonChunk))
      return { nivel: 4, motivo: "fuerte", faltan: 0 };
    if (points >= 14) return { nivel: 3, motivo: "buena", faltan: 0 };
    return { nivel: 2, motivo: "regular", faltan: 0 };
  }

  var LABEL = { corta: "corta", 1: "debil", 2: "regular", 3: "buena", 4: "fuerte" };
  /** The level's name ("Weak", "Strong"…); empty while nothing is typed. */
  function label(r) {
    if (r.motivo === "vacia") return "";
    return LP.t("clave.nivel." + (r.motivo === "corta" ? LABEL.corta : LABEL[r.nivel]));
  }
  /** The short tip under the bars; none once the password is strong. */
  function hint(r) {
    if (r.motivo === "fuerte") return "";
    return r.motivo === "corta" ? LP.t.plural("clave.corta", r.faltan, { n: r.faltan }) : LP.t("clave." + r.motivo);
  }

  var account = 0;
  /**
   * Adds the bars, the line of text and a polite live region under `input` (a password field inside its .campo).
   * opciones.contexto(): personal words to look for (email, name, company).
   * opciones.boton: the submit button; it looks muted below the minimum (still enabled) and plays a short "ready" when strong.
   * Returns { estado(), rechazar() } — rechazar() briefly marks an attempt that was refused (never touches the value).
   */
  function meter(input, options) {
    options = options || {};
    var id = "clave-" + ++account,
      field = input.closest(".campo") || input.parentNode;
    function node(type, className) {
      var n = document.createElement(type);
      if (className) n.className = className;
      return n;
    }
    var bars = node("div", "medidor-clave");
    bars.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 4; i++) bars.appendChild(node("span", "medidor-barra"));

    var msg = node("p", "medidor-texto"),
      level = node("span", "medidor-nivel"),
      tip = node("span", "medidor-pista");
    msg.id = id + "-texto";
    msg.appendChild(level);
    msg.appendChild(tip);
    var live = node("span", "a11y-solo-lector");
    live.setAttribute("aria-live", "polite");
    live.setAttribute("role", "status");

    field.appendChild(bars);
    field.appendChild(msg);
    field.appendChild(live);
    var before = input.getAttribute("aria-describedby");
    input.setAttribute("aria-describedby", (before ? before + " " : "") + msg.id);
    // password managers: a new password is offered and pasted like any other text; nothing here blocks either
    input.setAttribute("autocomplete", "new-password");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("spellcheck", "false");

    var current = null,
      announced = null,
      clock = null;
    function phrase(r) {
      return [label(r), hint(r)].filter(Boolean).join(". ");
    }
    function announce() {
      clearTimeout(clock);
      clock = null;
      if (!current || current.motivo === announced) return;
      announced = current.motivo;
      live.textContent = phrase(current);
    }
    function paint(origin) {
      var r = evaluate(input.value, options.contexto ? options.contexto() : []),
        previous = current;
      current = r;
      // bars lit: short = 1 (red), then one per level
      var full = r.motivo === "vacia" ? 0 : r.motivo === "corta" ? 1 : r.nivel;
      [bars, msg].forEach(function (n) {
        n.setAttribute("data-nivel", String(r.nivel));
        n.setAttribute("data-motivo", r.motivo);
      });
      bars.setAttribute("data-lleno", String(full));
      level.textContent = label(r);
      tip.textContent = hint(r);
      var b = options.boton;
      if (b) {
        var short = input.value.length < MINIMUM;
        // only a visual hint: the button stays a normal, enabled button, and a click says what is missing
        b.classList.toggle("btn-espera", short);
        var ready = r.nivel === 4;
        if (ready && (!previous || previous.nivel !== 4) && origin === "teclado") {
          b.classList.remove("btn-listo");
          void b.offsetWidth; // restart the one-shot "ready" animation
          b.classList.add("btn-listo");
        }
        if (!ready) b.classList.remove("btn-listo");
      }
      // the live region speaks after a pause in typing, and only when the message changes (never on every key)
      clearTimeout(clock);
      if (origin === "teclado") clock = setTimeout(announce, 900);
    }
    input.addEventListener("input", function () {
      paint("teclado");
    });
    input.addEventListener("blur", announce);
    paint("inicio");
    return {
      estado: function () {
        return current;
      },
      rechazar: function () {
        bars.classList.remove("medidor-rechazo");
        void bars.offsetWidth;
        bars.classList.add("medidor-rechazo");
        announced = null;
        announce();
      },
    };
  }

  return { evaluar: evaluate, medidor: meter, MINIMUM: MINIMUM };
})();
