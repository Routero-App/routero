/* =====================================================================
   15-clave.js — New-password field with live strength feedback (LP.clave)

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
  var MINIMO = 8; // the current rule (login.5); the server's own setting is what really decides
  var MAXIMO_BYTES = 72; // Supabase Auth refuses longer passwords (bcrypt only reads 72 bytes)

  /* The most used passwords (and their bases once trailing digits/symbols are removed). Short on purpose: it catches the
     obvious, it is not a leaked-password check (that one belongs to the auth provider). */
  var COMUNES = (
    "password passw0rd contrasena contraseña clave secreto secret welcome bienvenido letmein iloveyou teamo tequiero " +
    "admin administrator administrador qwerty qwertyuiop asdfgh asdfghjkl zxcvbn zxcvbnm abc abcdef abcdefgh abcd1234 " +
    "monkey dragon master shadow sunshine princess football baseball soccer futbol superman batman trustno1 starwars " +
    "pokemon naruto computer internet routero usuario user login hola holahola amor amormio mariposa tesoro " +
    "chocolate familia mexico colombia argentina españa espana america barcelona realmadrid america123 " +
    "changeme default guest invitado test prueba qazwsx 1q2w3e4r 1qaz2wsx q1w2e3r4 aa123456 iloveu " +
    "123456 1234567 12345678 123456789 1234567890 0123456789 987654321 111111 11111111 000000 00000000 " +
    "121212 123123 123123123 654321 666666 696969 7777777 112233 123321 159753 147258369 password1 password123"
  ).split(" ");
  var SET_COMUNES = {};
  COMUNES.forEach(function (p) {
    SET_COMUNES[p] = true;
  });
  var FILAS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "abcdefghijklmnopqrstuvwxyz", "01234567890"];

  function bytes(t) {
    return typeof TextEncoder === "function"
      ? new TextEncoder().encode(t).length
      : unescape(encodeURIComponent(t)).length;
  }
  function deLeet(s) {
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
  function esComun(t) {
    var l = t.toLowerCase(),
      b = base(t);
    if (SET_COMUNES[l] || SET_COMUNES[l.replace(/\s+/g, "")]) return true;
    if (b && (SET_COMUNES[b] || SET_COMUNES[deLeet(b)])) return true;
    return !!SET_COMUNES[deLeet(l)];
  }
  /** Length once repeats ("aaaa"), keyboard/alphabet runs ("1234", "qwer") and a block typed twice are counted as one. */
  function longitudEfectiva(t) {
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
      var largo = 0;
      for (var f = 0; f < FILAS.length && largo < 3; f++) {
        var fila = FILAS[f],
          inv = fila.split("").reverse().join(""),
          k = 3;
        while (i + k <= s.length && (fila.indexOf(s.slice(i, i + k)) >= 0 || inv.indexOf(s.slice(i, i + k)) >= 0)) k++;
        if (k - 1 >= 3) largo = Math.max(largo, k - 1);
      }
      if (largo >= 3) {
        n += 1;
        i += largo;
        continue;
      }
      n += 1;
      i += 1;
    }
    // the same block twice ("perroperro", "abc123abc123") counts once
    var mitad = s.length / 2;
    if (s.length >= 6 && s.length % 2 === 0 && s.slice(0, mitad) === s.slice(mitad)) n = Math.ceil(n / 2);
    return n;
  }
  /** Words of 3+ letters; "MiCasaVerde" counts Casa and Verde. */
  function palabras(t) {
    return (t.match(/[A-ZÀ-Þ]?[a-zß-ÿ]{2,}|[A-ZÀ-Þ]{3,}/g) || []).filter(function (w) {
      return w.length >= 3;
    }).length;
  }
  /** A well-known password used as a piece of a longer one ("Password!2024xy"). */
  function contieneComun(t) {
    var l = deLeet(t.toLowerCase());
    return COMUNES.some(function (p) {
      return p.length >= 5 && !/^\d+$/.test(p) && l.indexOf(deLeet(p)) >= 0;
    });
  }
  function clases(t) {
    return (
      (/[a-zà-ÿ]/.test(t) ? 1 : 0) +
      (/[A-ZÀ-Þ]/.test(t) ? 1 : 0) +
      (/\d/.test(t) ? 1 : 0) +
      (/[^A-Za-zÀ-ÿ\d\s]/.test(t) ? 1 : 0)
    );
  }
  /** Personal words (email name, person's name, company) found inside the password. */
  function esPersonal(t, contexto) {
    var l = t.toLowerCase();
    return (contexto || []).some(function (c) {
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
  function evaluar(texto, contexto) {
    var t = String(texto || "");
    if (!t) return { nivel: 0, motivo: "vacia", faltan: MINIMO };
    if (t.length < MINIMO) return { nivel: 0, motivo: "corta", faltan: MINIMO - t.length };
    if (bytes(t) > MAXIMO_BYTES) return { nivel: 1, motivo: "larga", faltan: 0 };
    if (esComun(t)) return { nivel: 1, motivo: "comun", faltan: 0 };
    if (esPersonal(t, contexto)) return { nivel: 1, motivo: "personal", faltan: 0 };
    var ef = longitudEfectiva(t),
      unicos = Object.keys(
        t
          .toLowerCase()
          .split("")
          .reduce(function (a, c) {
            a[c] = 1;
            return a;
          }, {})
      ).length;
    if (ef < MINIMO || unicos < 5) return { nivel: 1, motivo: "repetida", faltan: 0 };
    var w = palabras(t),
      c = clases(t),
      trozoComun = contieneComun(t),
      // words are what make a password long and memorable: each one beyond the first adds a little; mixing every kind of
      // character adds less than one extra word would
      puntos = ef + Math.max(0, w - 1) * 2 + (c >= 3 ? 2 : 0) - (trozoComun ? 6 : 0),
      // what a password manager generates: long, varied, no words to guess
      azar = !trozoComun && w <= 1 && c >= 3 && ef >= 14 && unicos / t.length >= 0.75;
    if (puntos >= 22 || azar || (w >= 4 && ef >= 16 && !trozoComun)) return { nivel: 4, motivo: "fuerte", faltan: 0 };
    if (puntos >= 14) return { nivel: 3, motivo: "buena", faltan: 0 };
    return { nivel: 2, motivo: "regular", faltan: 0 };
  }

  var ETIQUETA = { corta: "corta", 1: "debil", 2: "regular", 3: "buena", 4: "fuerte" };
  /** The level's name ("Weak", "Strong"…); empty while nothing is typed. */
  function etiqueta(r) {
    if (r.motivo === "vacia") return "";
    return LP.t("clave.nivel." + (r.motivo === "corta" ? ETIQUETA.corta : ETIQUETA[r.nivel]));
  }
  /** The short tip under the bars; none once the password is strong. */
  function pista(r) {
    if (r.motivo === "fuerte") return "";
    return r.motivo === "corta" ? LP.t.plural("clave.corta", r.faltan, { n: r.faltan }) : LP.t("clave." + r.motivo);
  }

  var cuenta = 0;
  /**
   * Adds the bars, the line of text and a polite live region under `input` (a password field inside its .campo).
   * opciones.contexto(): personal words to look for (email, name, company).
   * opciones.boton: the submit button; it looks muted below the minimum (still enabled) and plays a short "ready" when strong.
   * Returns { estado(), rechazar() } — rechazar() briefly marks an attempt that was refused (never touches the value).
   */
  function medidor(input, opciones) {
    opciones = opciones || {};
    var id = "clave-" + ++cuenta,
      campo = input.closest(".campo") || input.parentNode;
    function nodo(tipo, clase) {
      var n = document.createElement(tipo);
      if (clase) n.className = clase;
      return n;
    }
    var barras = nodo("div", "medidor-clave");
    barras.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 4; i++) barras.appendChild(nodo("span", "medidor-barra"));

    var msg = nodo("p", "medidor-texto"),
      nivel = nodo("span", "medidor-nivel"),
      consejo = nodo("span", "medidor-pista");
    msg.id = id + "-texto";
    msg.appendChild(nivel);
    msg.appendChild(consejo);
    var vivo = nodo("span", "a11y-solo-lector");
    vivo.setAttribute("aria-live", "polite");
    vivo.setAttribute("role", "status");

    campo.appendChild(barras);
    campo.appendChild(msg);
    campo.appendChild(vivo);
    var antes = input.getAttribute("aria-describedby");
    input.setAttribute("aria-describedby", (antes ? antes + " " : "") + msg.id);
    // password managers: a new password is offered and pasted like any other text; nothing here blocks either
    input.setAttribute("autocomplete", "new-password");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("spellcheck", "false");

    var actual = null,
      anunciado = null,
      reloj = null;
    function frase(r) {
      return [etiqueta(r), pista(r)].filter(Boolean).join(". ");
    }
    function anunciar() {
      clearTimeout(reloj);
      reloj = null;
      if (!actual || actual.motivo === anunciado) return;
      anunciado = actual.motivo;
      vivo.textContent = frase(actual);
    }
    function pintar(origen) {
      var r = evaluar(input.value, opciones.contexto ? opciones.contexto() : []),
        previo = actual;
      actual = r;
      // bars lit: short = 1 (red), then one per level
      var lleno = r.motivo === "vacia" ? 0 : r.motivo === "corta" ? 1 : r.nivel;
      [barras, msg].forEach(function (n) {
        n.setAttribute("data-nivel", String(r.nivel));
        n.setAttribute("data-motivo", r.motivo);
      });
      barras.setAttribute("data-lleno", String(lleno));
      nivel.textContent = etiqueta(r);
      consejo.textContent = pista(r);
      var b = opciones.boton;
      if (b) {
        var corta = input.value.length < MINIMO;
        // only a visual hint: the button stays a normal, enabled button, and a click says what is missing
        b.classList.toggle("btn-espera", corta);
        var listo = r.nivel === 4;
        if (listo && (!previo || previo.nivel !== 4) && origen === "teclado") {
          b.classList.remove("btn-listo");
          void b.offsetWidth; // restart the one-shot "ready" animation
          b.classList.add("btn-listo");
        }
        if (!listo) b.classList.remove("btn-listo");
      }
      // the live region speaks after a pause in typing, and only when the message changes (never on every key)
      clearTimeout(reloj);
      if (origen === "teclado") reloj = setTimeout(anunciar, 900);
    }
    input.addEventListener("input", function () {
      pintar("teclado");
    });
    input.addEventListener("blur", anunciar);
    pintar("inicio");
    return {
      estado: function () {
        return actual;
      },
      rechazar: function () {
        barras.classList.remove("medidor-rechazo");
        void barras.offsetWidth;
        barras.classList.add("medidor-rechazo");
        anunciado = null;
        anunciar();
      },
    };
  }

  return { evaluar: evaluar, medidor: medidor, MINIMO: MINIMO };
})();
