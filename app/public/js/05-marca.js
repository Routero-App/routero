/* =====================================================================
   05-marca.js — Marca de la empresa (LP.marca)
   Nombre, logo y colores salen de config.marca (ver completarMarca en
   01-almacen.js). Aquí: contraste AA, colores derivados, aplicarlos a la
   pantalla en tiempo de ejecución y reducir el logo en el dispositivo.
   Los colores de fábrica (#12263F / #F0761E) son los de siempre: con
   ellos no se toca ninguna variable CSS (se ve exactamente igual que antes).
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.marca = (function () {
  "use strict";
  var DEF = { principal: "#12263F", acento: "#F0761E" };
  var MAX_LOGO = 60 * 1024; // el bucket privado de Storage (routero-fotos) no admite más
  var appliedSignature = null;
  var neutral = false; // antes de iniciar sesión en modo Routero: sin la marca de ninguna empresa

  /* ---------- color ---------- */
  function validHex(h) {
    return /^#[0-9a-f]{6}$/i.test(String(h || ""));
  }
  function aRgb(h) {
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  function aHex(r) {
    return (
      "#" +
      r
        .map(function (n) {
          n = Math.max(0, Math.min(255, Math.round(n)));
          return (n < 16 ? "0" : "") + n.toString(16);
        })
        .join("")
        .toUpperCase()
    );
  }
  function luminance(h) {
    var c = aRgb(h).map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  /** Razón de contraste WCAG entre dos colores (1 a 21). */
  function contrast(a, b) {
    var la = luminance(a),
      lb = luminance(b),
      hi = Math.max(la, lb),
      lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  /** Mezcla a con b: t = 0 → a, t = 1 → b. */
  function mix(a, b, t) {
    var x = aRgb(a),
      y = aRgb(b);
    return aHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
  }
  /** Oscurece el color hasta que el texto blanco encima cumpla la razón mínima. */
  function suggestDark(h, min) {
    var c = validHex(h) ? h.toUpperCase() : DEF.principal,
      i = 0;
    while (contrast(c, "#FFFFFF") < (min || 4.5) && i < 40) {
      c = mix(c, "#000000", 0.06);
      i++;
    }
    return c;
  }
  var isDefault = function (p, a) {
    return String(p).toUpperCase() === DEF.principal && String(a).toUpperCase() === DEF.acento;
  };

  /** Avisos de contraste (AA). Devuelve [{campo, mensaje, sugerido}]. Los colores de fábrica no avisan. */
  function notices(main, accent) {
    var r = [];
    if (!validHex(main) || !validHex(accent)) return [{ campo: "formato", mensaje: LP.t("marca.1"), sugerido: "" }];
    if (isDefault(main, accent)) return r;
    if (main.toUpperCase() !== DEF.principal && contrast(main, "#FFFFFF") < 4.5) {
      r.push({
        campo: "principal",
        sugerido: suggestDark(main, 4.5),
        mensaje: LP.t("marca.2") + " " + contrast(main, "#FFFFFF").toFixed(1) + LP.t("marca.3"),
      });
    }
    if (accent.toUpperCase() !== DEF.acento && contrast(accent, "#FFFFFF") < 3) {
      r.push({
        campo: "acento",
        sugerido: suggestDark(accent, 3),
        mensaje: LP.t("marca.4") + " " + contrast(accent, "#FFFFFF").toFixed(1) + LP.t("marca.5"),
      });
    }
    return r;
  }

  /** Variables CSS derivadas de los dos colores elegidos. */
  function derived(main, accent) {
    var barText = mix(main, "#FFFFFF", 0.78);
    if (contrast(barText, main) < 4.5) barText = "#FFFFFF";
    return {
      "--barra": main.toUpperCase(),
      "--barra-texto": barText,
      "--acento": accent.toUpperCase(),
      "--acento-osc": mix(accent, "#000000", 0.12),
      "--acento-suave": mix(accent, "#FFFFFF", 0.88),
      "--acento-en-barra": mix(accent, main, 0.72), // the accent laid over the sidebar (avatar, profile badge)
      "--sombra-barra": mix(main, "#000000", 0.6) + "59", // shadows on the sidebar take its own colour (35 % alpha)
    };
  }

  /* ---------- textos ---------- */
  function brandOf(cfg) {
    return (cfg && cfg.marca) || {};
  }
  function shortName(cfg) {
    var m = brandOf(cfg);
    return m.nombreCorto || m.nombre || "Routero";
  }
  function title(cfg) {
    return shortName(cfg) + " " + LP.t("marca.6");
  }
  /** "Soda Tax (1.5¢/oz)" salvo que la empresa le haya puesto otro nombre. */
  function taxName(cfg) {
    var t = (cfg && cfg.impuestos) || {};
    return t.sodaNombre
      ? String(t.sodaNombre)
      : LP.t("marca.7") + (t.sodaCentavosOz === undefined ? 1.5 : t.sodaCentavosOz) + "¢/oz)";
  }

  /* ---------- aplicar a la pantalla ---------- */
  function putVars(vars) {
    var s = document.documentElement.style;
    [
      "--barra",
      "--barra-texto",
      "--acento",
      "--acento-osc",
      "--acento-suave",
      "--acento-en-barra",
      "--sombra-barra",
    ].forEach(function (k) {
      if (vars && vars[k]) s.setProperty(k, vars[k]);
      else s.removeProperty(k);
    });
  }
  function applyBasic(m) {
    if (typeof document === "undefined") return;
    var p = validHex(m.colorPrincipal) ? m.colorPrincipal : DEF.principal,
      a = validHex(m.colorAcento) ? m.colorAcento : DEF.acento;
    putVars(isDefault(p, a) ? null : derived(p, a));
    var tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute("content", p.toUpperCase());
    var short = m.nombreCorto || m.nombre || "Routero";
    var mt = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (mt) mt.setAttribute("content", short);
    document.title = short + " " + LP.t("marca.6");
    var cl = document.querySelector(".cargando-logo");
    if (cl) cl.textContent = short.toUpperCase();
    var mn = document.querySelector(".marca-nombre");
    if (mn) mn.textContent = short.toUpperCase();
    var ms = document.querySelector(".marca-sub");
    if (ms) {
      ms.textContent = String(m.eslogan || "").toUpperCase();
      ms.style.display = m.eslogan ? "" : "none";
    }
    var logo = document.getElementById("marca-logo");
    var profile = document.querySelector(".marca-perfil");
    var box = document.querySelector(".marca");
    var ref = LP.fotosStorage && LP.fotosStorage.esReferenciaLogo(m.logo) ? m.logo : "";
    function ensureProfile() {
      if (!box || profile) return;
      profile = document.createElement("div");
      profile.className = "marca-perfil";
      profile.setAttribute("aria-hidden", "true");
      if (typeof document.createElementNS === "function") {
        var ns = "http://www.w3.org/2000/svg";
        var svg = document.createElementNS(ns, "svg");
        svg.setAttribute("width", "24");
        svg.setAttribute("height", "24");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "1.9");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");
        var head = document.createElementNS(ns, "circle");
        head.setAttribute("cx", "12");
        head.setAttribute("cy", "8.5");
        head.setAttribute("r", "3.75");
        head.setAttribute("fill", "currentColor");
        head.setAttribute("fill-opacity", "0.18");
        var body = document.createElementNS(ns, "path");
        body.setAttribute("d", "M4.8 19.5c1.3-3.4 4-5.2 7.2-5.2s5.9 1.8 7.2 5.2");
        body.setAttribute("fill", "currentColor");
        body.setAttribute("fill-opacity", "0.14");
        svg.appendChild(head);
        svg.appendChild(body);
        profile.appendChild(svg);
      }
      box.insertBefore(profile, box.firstChild);
    }
    function removeProfile() {
      if (profile && profile.parentNode) profile.parentNode.removeChild(profile);
      profile = null;
    }
    if (box) {
      if (ref) {
        if (!logo) {
          logo = document.createElement("img");
          logo.id = "marca-logo";
          logo.alt = "";
          box.insertBefore(logo, box.firstChild);
        }
        if (logo.getAttribute("data-logo") !== ref) {
          // se pinta cuando llega la descarga autenticada (en memoria); mientras tanto se muestra el avatar de perfil
          ensureProfile();
          logo.setAttribute("data-logo", ref);
          logo.removeAttribute("src");
          logo.style.display = "none";
          var img = logo;
          LP.fotosStorage.cargarLogo(ref).then(
            function (d) {
              if (d && img.getAttribute("data-logo") === ref) {
                removeProfile();
                img.setAttribute("src", d);
                img.style.display = "";
              } else if (!d && img.getAttribute("data-logo") === ref) img.removeAttribute("data-logo"); // sin sesión aún: la próxima aplicación lo pide
            },
            function () {} // sin red o sin sesión todavía: se reintenta al volver la red (evento online)
          );
        } else if (logo.getAttribute("src")) {
          removeProfile();
        }
      } else {
        if (logo) logo.parentNode.removeChild(logo);
        ensureProfile();
      }
    }
    var h1 = document.getElementById("titulo");
    if (h1 && !h1.textContent) h1.textContent = short;
  }
  /** Aplica config.marca. Es barato: no hace nada si no cambió. */
  function apply() {
    if (neutral || !LP.datos || !LP.datos.config) return;
    var m = brandOf(LP.datos.config());
    var signature = [m.nombre, m.nombreCorto, m.eslogan, m.colorPrincipal, m.colorAcento, m.logo || ""].join("|");
    if (signature === appliedSignature) return;
    appliedSignature = signature;
    applyBasic(m);
  }
  /** Vista previa en vivo (sin guardar). Pasar null para volver a lo guardado. */
  function preview(m) {
    if (!m) {
      appliedSignature = null;
      apply();
      return;
    }
    var base = LP.datos && LP.datos.config ? brandOf(LP.datos.config()) : {};
    var mezcla = {};
    Object.keys(base).forEach(function (k) {
      mezcla[k] = base[k];
    });
    Object.keys(m).forEach(function (k) {
      mezcla[k] = m[k];
    });
    appliedSignature = null;
    applyBasic(mezcla);
  }
  /** Pantalla de entrada del modo Routero: "Routero" y colores de fábrica, sin la marca guardada en este dispositivo.
      La de la empresa se aplica al entrar (liberar). */
  function neutro() {
    neutral = true;
    appliedSignature = null;
    if (typeof document !== "undefined") applyBasic({});
  }
  function release() {
    neutral = false;
    appliedSignature = null;
  }
  /* ---------- logo ---------- */
  /** Reduce una imagen (File) a PNG/JPEG ≤ 60 KB, máx. 400 × 160 px. Promesa de Blob. */
  function shrinkLogo(file) {
    return new Promise(function (ok, bad) {
      if (!file || !/^image\/(png|jpeg)$/.test(file.type)) {
        bad(new Error(LP.t("marca.8")));
        return;
      }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onerror = function () {
        URL.revokeObjectURL(url);
        bad(new Error(LP.t("marca.a")));
      };
      img.onload = function () {
        URL.revokeObjectURL(url);
        var esc = Math.min(1, 400 / img.width, 160 / img.height);
        var w = Math.max(1, Math.round(img.width * esc)),
          h = Math.max(1, Math.round(img.height * esc));
        var attempts = [
          ["image/png", 1, 1],
          ["image/jpeg", 0.9, 1],
          ["image/jpeg", 0.75, 0.8],
          ["image/jpeg", 0.6, 0.6],
          ["image/jpeg", 0.5, 0.4],
        ];
        function tryIt(i) {
          if (i >= attempts.length) {
            bad(new Error(LP.t("marca.b")));
            return;
          }
          var cv = document.createElement("canvas"),
            f = attempts[i][2];
          cv.width = Math.max(1, Math.round(w * f));
          cv.height = Math.max(1, Math.round(h * f));
          var cx = cv.getContext("2d");
          if (attempts[i][0] === "image/jpeg") {
            cx.fillStyle = "#fff";
            cx.fillRect(0, 0, cv.width, cv.height);
          }
          cx.drawImage(img, 0, 0, cv.width, cv.height);
          cv.toBlob(
            function (b) {
              if (b && b.type === attempts[i][0] && b.size <= MAX_LOGO) ok(b);
              else tryIt(i + 1);
            },
            attempts[i][0],
            attempts[i][1]
          );
        }
        tryIt(0);
      };
      img.src = url;
    });
  }
  /** Elige un archivo: lo reduce, lo sube a Storage y devuelve la referencia "storage:<ruta>" (lo único que se guarda). */
  function uploadChosenLogo(file) {
    return shrinkLogo(file).then(function (blob) {
      return LP.fotosStorage.subirLogo(blob);
    });
  }
  /** Pinta el logo (por su referencia) dentro de caja con llamadas al DOM; sin logo, el texto "vacio". */
  function paintLogo(box, ref, alt, empty) {
    box.textContent = "";
    if (!LP.fotosStorage || !LP.fotosStorage.esReferenciaLogo(ref)) {
      var t = document.createElement("span");
      t.className = "sub";
      t.textContent = empty;
      box.appendChild(t);
      return;
    }
    var img = document.createElement("img");
    img.alt = alt;
    img.setAttribute("data-logo", ref);
    img.style.maxHeight = "48px";
    img.style.maxWidth = "160px";
    img.style.background = "#eee";
    img.style.borderRadius = "6px";
    img.style.display = "none";
    box.appendChild(img);
    LP.fotosStorage.cargarLogo(ref).then(
      function (d) {
        if (d && img.isConnected && img.getAttribute("data-logo") === ref) {
          img.setAttribute("src", d);
          img.style.display = "";
        }
      },
      function () {}
    );
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function")
    window.addEventListener("online", function () {
      appliedSignature = null; // vuelve a pedir un logo que no llegó
      var l = document.getElementById("marca-logo");
      if (l && !l.getAttribute("src")) l.removeAttribute("data-logo");
      apply();
    });

  return {
    DEFECTO: DEF,
    MAX_LOGO: MAX_LOGO,
    hexValido: validHex,
    luminancia: luminance,
    contraste: contrast,
    mezclar: mix,
    sugerirOscuro: suggestDark,
    avisos: notices,
    derivados: derived,
    nombreCorto: shortName,
    titulo: title,
    nombreImpuesto: taxName,
    aplicar: apply,
    neutro: neutro,
    liberar: release,
    vistaPrevia: preview,
    reducirLogo: shrinkLogo,
    subirLogoElegido: uploadChosenLogo,
    pintarLogo: paintLogo,
  };
})();
