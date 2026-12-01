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
  var CLAVE_CACHE = "lapopular:marca-cache"; // mismo prefijo del almacén (no cambia, ver CONTRIBUIR.md)
  var MAX_LOGO = 200 * 1024;
  var firmaAplicada = null;
  var neutral = false; // antes de iniciar sesión en modo Routero: sin la marca de ninguna empresa

  /* ---------- color ---------- */
  function hexValido(h) {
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
  function luminancia(h) {
    var c = aRgb(h).map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  /** Razón de contraste WCAG entre dos colores (1 a 21). */
  function contraste(a, b) {
    var la = luminancia(a),
      lb = luminancia(b),
      hi = Math.max(la, lb),
      lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  /** Mezcla a con b: t = 0 → a, t = 1 → b. */
  function mezclar(a, b, t) {
    var x = aRgb(a),
      y = aRgb(b);
    return aHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
  }
  /** Oscurece el color hasta que el texto blanco encima cumpla la razón mínima. */
  function sugerirOscuro(h, minimo) {
    var c = hexValido(h) ? h.toUpperCase() : DEF.principal,
      i = 0;
    while (contraste(c, "#FFFFFF") < (minimo || 4.5) && i < 40) {
      c = mezclar(c, "#000000", 0.06);
      i++;
    }
    return c;
  }
  var esPorDefecto = function (p, a) {
    return String(p).toUpperCase() === DEF.principal && String(a).toUpperCase() === DEF.acento;
  };

  /** Avisos de contraste (AA). Devuelve [{campo, mensaje, sugerido}]. Los colores de fábrica no avisan. */
  function avisos(principal, acento) {
    var r = [];
    if (!hexValido(principal) || !hexValido(acento))
      return [{ campo: "formato", mensaje: LP.t("marca.1"), sugerido: "" }];
    if (esPorDefecto(principal, acento)) return r;
    if (principal.toUpperCase() !== DEF.principal && contraste(principal, "#FFFFFF") < 4.5) {
      r.push({
        campo: "principal",
        sugerido: sugerirOscuro(principal, 4.5),
        mensaje: LP.t("marca.2") + " " + contraste(principal, "#FFFFFF").toFixed(1) + LP.t("marca.3"),
      });
    }
    if (acento.toUpperCase() !== DEF.acento && contraste(acento, "#FFFFFF") < 3) {
      r.push({
        campo: "acento",
        sugerido: sugerirOscuro(acento, 3),
        mensaje: LP.t("marca.4") + " " + contraste(acento, "#FFFFFF").toFixed(1) + LP.t("marca.5"),
      });
    }
    return r;
  }

  /** Variables CSS derivadas de los dos colores elegidos. */
  function derivados(principal, acento) {
    var barraTexto = mezclar(principal, "#FFFFFF", 0.78);
    if (contraste(barraTexto, principal) < 4.5) barraTexto = "#FFFFFF";
    return {
      "--barra": principal.toUpperCase(),
      "--barra-texto": barraTexto,
      "--acento": acento.toUpperCase(),
      "--acento-osc": mezclar(acento, "#000000", 0.12),
      "--acento-suave": mezclar(acento, "#FFFFFF", 0.88),
    };
  }

  /* ---------- textos ---------- */
  function marcaDe(cfg) {
    return (cfg && cfg.marca) || {};
  }
  function nombreCorto(cfg) {
    var m = marcaDe(cfg);
    return m.nombreCorto || m.nombre || "Routero";
  }
  function titulo(cfg) {
    return nombreCorto(cfg) + " " + LP.t("marca.6");
  }
  /** "Soda Tax (1.5¢/oz)" salvo que la empresa le haya puesto otro nombre. */
  function nombreImpuesto(cfg) {
    var t = (cfg && cfg.impuestos) || {};
    return t.sodaNombre
      ? String(t.sodaNombre)
      : LP.t("marca.7") + (t.sodaCentavosOz === undefined ? 1.5 : t.sodaCentavosOz) + "¢/oz)";
  }

  /* ---------- aplicar a la pantalla ---------- */
  function ponVars(vars) {
    var s = document.documentElement.style;
    ["--barra", "--barra-texto", "--acento", "--acento-osc", "--acento-suave"].forEach(function (k) {
      if (vars && vars[k]) s.setProperty(k, vars[k]);
      else s.removeProperty(k);
    });
  }
  function aplicarBasico(m) {
    if (typeof document === "undefined") return;
    var p = hexValido(m.colorPrincipal) ? m.colorPrincipal : DEF.principal,
      a = hexValido(m.colorAcento) ? m.colorAcento : DEF.acento;
    ponVars(esPorDefecto(p, a) ? null : derivados(p, a));
    var tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.setAttribute("content", p.toUpperCase());
    var corto = m.nombreCorto || m.nombre || "Routero";
    var mt = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (mt) mt.setAttribute("content", corto);
    document.title = corto + " " + LP.t("marca.6");
    var cl = document.querySelector(".cargando-logo");
    if (cl) cl.textContent = corto.toUpperCase();
    var mn = document.querySelector(".marca-nombre");
    if (mn) mn.textContent = corto.toUpperCase();
    var ms = document.querySelector(".marca-sub");
    if (ms) {
      ms.textContent = String(m.eslogan || "").toUpperCase();
      ms.style.display = m.eslogan ? "" : "none";
    }
    var logo = document.getElementById("marca-logo");
    var caja = document.querySelector(".marca");
    if (caja) {
      if (m.logo && /^data:image\/(png|jpeg);base64,/.test(m.logo)) {
        if (!logo) {
          logo = document.createElement("img");
          logo.id = "marca-logo";
          logo.alt = "";
          caja.insertBefore(logo, caja.firstChild);
        }
        if (logo.getAttribute("src") !== m.logo) logo.setAttribute("src", m.logo);
      } else if (logo) logo.parentNode.removeChild(logo);
    }
    var h1 = document.getElementById("titulo");
    if (h1 && !h1.textContent) h1.textContent = corto;
  }
  /** Aplica config.marca. Es barato: no hace nada si no cambió. */
  function aplicar() {
    if (neutral || !LP.datos || !LP.datos.config) return;
    var m = marcaDe(LP.datos.config());
    var firma = [m.nombre, m.nombreCorto, m.eslogan, m.colorPrincipal, m.colorAcento, (m.logo || "").length].join("|");
    if (firma === firmaAplicada) return;
    firmaAplicada = firma;
    aplicarBasico(m);
    if (!(LP.login && LP.login.activo))
      try {
        localStorage.setItem(
          CLAVE_CACHE,
          JSON.stringify({
            nombreCorto: m.nombreCorto,
            nombre: m.nombre,
            eslogan: m.eslogan || "",
            colorPrincipal: m.colorPrincipal,
            colorAcento: m.colorAcento,
          })
        );
      } catch (e) {
        /* nada */
      }
  }
  /** Vista previa en vivo (sin guardar). Pasar null para volver a lo guardado. */
  function vistaPrevia(m) {
    if (!m) {
      firmaAplicada = null;
      aplicar();
      return;
    }
    var base = LP.datos && LP.datos.config ? marcaDe(LP.datos.config()) : {};
    var mezcla = {};
    Object.keys(base).forEach(function (k) {
      mezcla[k] = base[k];
    });
    Object.keys(m).forEach(function (k) {
      mezcla[k] = m[k];
    });
    firmaAplicada = null;
    aplicarBasico(mezcla);
  }
  /** Pantalla de entrada del modo Routero: "Routero" y colores de fábrica, sin la marca guardada en este dispositivo.
      La de la empresa se aplica al entrar (liberar). */
  function neutro() {
    neutral = true;
    firmaAplicada = null;
    if (typeof document !== "undefined") aplicarBasico({});
  }
  function liberar() {
    neutral = false;
    firmaAplicada = null;
  }
  /** Modo Routero con inicio de sesión: ¿esta pantalla todavía no sabe de qué empresa es? */
  function esperaLogin() {
    return (
      typeof window !== "undefined" &&
      !!(window.ROUTERO && window.ROUTERO.url && window.ROUTERO.publishableKey) &&
      !window.LP_SIN_LOGIN
    );
  }
  /** Antes de que carguen los datos: nombre y colores de la última vez (evita el parpadeo). */
  function aplicarCache() {
    if (typeof document === "undefined" || esperaLogin()) return;
    try {
      var t = localStorage.getItem(CLAVE_CACHE);
      if (t) aplicarBasico(JSON.parse(t));
    } catch (e) {
      /* nada */
    }
  }

  /* ---------- logo ---------- */
  function bytesDataURL(d) {
    var i = String(d).indexOf(",");
    return i < 0 ? 0 : Math.floor(((String(d).length - i - 1) * 3) / 4);
  }
  /** Reduce una imagen (File) a PNG/JPEG ≤ 200 KB, máx. 400 × 160 px. Promesa de dataURL. */
  function reducirLogo(archivo) {
    return new Promise(function (ok, mal) {
      if (!archivo || !/^image\/(png|jpeg)$/.test(archivo.type)) {
        mal(new Error(LP.t("marca.8")));
        return;
      }
      var lector = new FileReader();
      lector.onerror = function () {
        mal(new Error(LP.t("marca.9")));
      };
      lector.onload = function () {
        var img = new Image();
        img.onerror = function () {
          mal(new Error(LP.t("marca.a")));
        };
        img.onload = function () {
          var esc = Math.min(1, 400 / img.width, 160 / img.height);
          var w = Math.max(1, Math.round(img.width * esc)),
            h = Math.max(1, Math.round(img.height * esc));
          var intentos = [
            ["image/png", 1, 1],
            ["image/jpeg", 0.9, 1],
            ["image/jpeg", 0.75, 0.8],
            ["image/jpeg", 0.6, 0.6],
            ["image/jpeg", 0.5, 0.4],
          ];
          for (var i = 0; i < intentos.length; i++) {
            var cv = document.createElement("canvas"),
              f = intentos[i][2];
            cv.width = Math.max(1, Math.round(w * f));
            cv.height = Math.max(1, Math.round(h * f));
            var cx = cv.getContext("2d");
            if (intentos[i][0] === "image/jpeg") {
              cx.fillStyle = "#fff";
              cx.fillRect(0, 0, cv.width, cv.height);
            }
            cx.drawImage(img, 0, 0, cv.width, cv.height);
            var d = cv.toDataURL(intentos[i][0], intentos[i][1]);
            if (bytesDataURL(d) <= MAX_LOGO) {
              ok(d);
              return;
            }
          }
          mal(new Error(LP.t("marca.b")));
        };
        img.src = lector.result;
      };
      lector.readAsDataURL(archivo);
    });
  }

  aplicarCache();

  return {
    DEFECTO: DEF,
    MAX_LOGO: MAX_LOGO,
    hexValido: hexValido,
    luminancia: luminancia,
    contraste: contraste,
    mezclar: mezclar,
    sugerirOscuro: sugerirOscuro,
    avisos: avisos,
    derivados: derivados,
    nombreCorto: nombreCorto,
    titulo: titulo,
    nombreImpuesto: nombreImpuesto,
    aplicar: aplicar,
    neutro: neutro,
    liberar: liberar,
    vistaPrevia: vistaPrevia,
    aplicarCache: aplicarCache,
    reducirLogo: reducirLogo,
    bytesDataURL: bytesDataURL,
  };
})();
