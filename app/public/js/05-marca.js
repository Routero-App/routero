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
      "--acento-en-barra": mezclar(acento, principal, 0.72), // the accent laid over the sidebar (avatar, profile badge)
      "--sombra-barra": mezclar(principal, "#000000", 0.6) + "59", // shadows on the sidebar take its own colour (35 % alpha)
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
    var perfil = document.querySelector(".marca-perfil");
    var caja = document.querySelector(".marca");
    var ref = LP.fotosStorage && LP.fotosStorage.esReferenciaLogo(m.logo) ? m.logo : "";
    function asegurarPerfil() {
      if (!caja || perfil) return;
      perfil = document.createElement("div");
      perfil.className = "marca-perfil";
      perfil.setAttribute("aria-hidden", "true");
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
        perfil.appendChild(svg);
      }
      caja.insertBefore(perfil, caja.firstChild);
    }
    function quitarPerfil() {
      if (perfil && perfil.parentNode) perfil.parentNode.removeChild(perfil);
      perfil = null;
    }
    if (caja) {
      if (ref) {
        if (!logo) {
          logo = document.createElement("img");
          logo.id = "marca-logo";
          logo.alt = "";
          caja.insertBefore(logo, caja.firstChild);
        }
        if (logo.getAttribute("data-logo") !== ref) {
          // se pinta cuando llega la descarga autenticada (en memoria); mientras tanto se muestra el avatar de perfil
          asegurarPerfil();
          logo.setAttribute("data-logo", ref);
          logo.removeAttribute("src");
          logo.style.display = "none";
          var img = logo;
          LP.fotosStorage.cargarLogo(ref).then(
            function (d) {
              if (d && img.getAttribute("data-logo") === ref) {
                quitarPerfil();
                img.setAttribute("src", d);
                img.style.display = "";
              } else if (!d && img.getAttribute("data-logo") === ref) img.removeAttribute("data-logo"); // sin sesión aún: la próxima aplicación lo pide
            },
            function () {} // sin red o sin sesión todavía: se reintenta al volver la red (evento online)
          );
        } else if (logo.getAttribute("src")) {
          quitarPerfil();
        }
      } else {
        if (logo) logo.parentNode.removeChild(logo);
        asegurarPerfil();
      }
    }
    var h1 = document.getElementById("titulo");
    if (h1 && !h1.textContent) h1.textContent = corto;
  }
  /** Aplica config.marca. Es barato: no hace nada si no cambió. */
  function aplicar() {
    if (neutral || !LP.datos || !LP.datos.config) return;
    var m = marcaDe(LP.datos.config());
    var firma = [m.nombre, m.nombreCorto, m.eslogan, m.colorPrincipal, m.colorAcento, m.logo || ""].join("|");
    if (firma === firmaAplicada) return;
    firmaAplicada = firma;
    aplicarBasico(m);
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
  /* ---------- logo ---------- */
  /** Reduce una imagen (File) a PNG/JPEG ≤ 60 KB, máx. 400 × 160 px. Promesa de Blob. */
  function reducirLogo(archivo) {
    return new Promise(function (ok, mal) {
      if (!archivo || !/^image\/(png|jpeg)$/.test(archivo.type)) {
        mal(new Error(LP.t("marca.8")));
        return;
      }
      var url = URL.createObjectURL(archivo);
      var img = new Image();
      img.onerror = function () {
        URL.revokeObjectURL(url);
        mal(new Error(LP.t("marca.a")));
      };
      img.onload = function () {
        URL.revokeObjectURL(url);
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
        function probar(i) {
          if (i >= intentos.length) {
            mal(new Error(LP.t("marca.b")));
            return;
          }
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
          cv.toBlob(
            function (b) {
              if (b && b.type === intentos[i][0] && b.size <= MAX_LOGO) ok(b);
              else probar(i + 1);
            },
            intentos[i][0],
            intentos[i][1]
          );
        }
        probar(0);
      };
      img.src = url;
    });
  }
  /** Elige un archivo: lo reduce, lo sube a Storage y devuelve la referencia "storage:<ruta>" (lo único que se guarda). */
  function subirLogoElegido(archivo) {
    return reducirLogo(archivo).then(function (blob) {
      return LP.fotosStorage.subirLogo(blob);
    });
  }
  /** Pinta el logo (por su referencia) dentro de caja con llamadas al DOM; sin logo, el texto "vacio". */
  function pintarLogo(caja, ref, alt, vacio) {
    caja.textContent = "";
    if (!LP.fotosStorage || !LP.fotosStorage.esReferenciaLogo(ref)) {
      var t = document.createElement("span");
      t.className = "sub";
      t.textContent = vacio;
      caja.appendChild(t);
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
    caja.appendChild(img);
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
      firmaAplicada = null; // vuelve a pedir un logo que no llegó
      var l = document.getElementById("marca-logo");
      if (l && !l.getAttribute("src")) l.removeAttribute("data-logo");
      aplicar();
    });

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
    reducirLogo: reducirLogo,
    subirLogoElegido: subirLogoElegido,
    pintarLogo: pintarLogo,
  };
})();
