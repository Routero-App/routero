/* =====================================================================
   07-photos.js — Reference photos for products and presentations (LP.fotos)
   GENERIC mechanism: any company can have a photo per product and, optionally, per presentation.
   Fields (optional; the presentation uses its own and, if it has none, the product's):
     producto.foto / variante.foto   relative path in the company's data package
                                     ("datos-empresas/<company>/fotos/x.webp") or a photo uploaded from the
                                     device (WebP/JPEG data URL shrunk to 300 px) or a "storage:" reference
   There are no photos by link to another site: the CSP (img-src) only allows our own photos, so an https link would never
   be painted (tester, Dec 18). Everything painted goes through validar(): never javascript:, https:, arbitrary data: or paths with "..".
   ===================================================================== */
var LP = (window.LP = window.LP || {});

LP.fotos = (function () {
  "use strict";
  var ROUTE = /^datos-empresas\/[a-z0-9-]+\/fotos\/[A-Za-z0-9._-]+\.(?:webp|jpe?g|png)$/;
  var DATA = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+\/]+={0,2}$/;
  var MAX_BYTES = 60 * 1024; // cap for a photo stored in the product (the shrinking aims for ~20 KB)
  var SIDE = 300; // maximum side when uploading our own photo
  var ICON =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>';

  function esc(t) {
    return LP.util.esc(t);
  }
  function bytesDataURL(d) {
    var i = String(d).indexOf(",");
    return i < 0 ? 0 : Math.floor(((String(d).length - i - 1) * 3) / 4);
  }

  /** Returns the clean value if it's an allowed photo; otherwise "". */
  function validate(value) {
    if (typeof value !== "string") return "";
    var v = value.trim();
    if (!v || v.length > 90000) return "";
    if (LP.fotosStorage && LP.fotosStorage.isReference(v)) return v;
    if (ROUTE.test(v)) return v;
    if (v.slice(0, 11) === "data:image/") return DATA.test(v) && bytesDataURL(v) <= MAX_BYTES ? v : "";
    return "";
  }
  function isRoute(v) {
    return ROUTE.test(v);
  }
  /** In the single file (dist/index.html) the data package photos don't travel: they're not requested. */
  function usable(value) {
    var v = validate(value);
    if (v && isRoute(v) && window.LP_SIN_FOTOS) return "";
    return v;
  }
  /** Effective photo of a presentation: its own → the product's. */
  function font(p, v) {
    return (v && usable(v.foto)) || (p && usable(p.foto)) || "";
  }
  function hasOwnPhoto(o) {
    return !!(o && validate(o.foto));
  }

  /** Fixed-size thumbnail (the layout doesn't jump); without a photo, a neutral placeholder. */
  function thumbnailHtml(p, v, size) {
    size = size || 48;
    var src = font(p, v),
      state = ' style="width:' + size + "px;height:" + size + 'px"';
    if (LP.fotosStorage && LP.fotosStorage.isReference(src))
      return LP.fotosStorage.miniaturaHtml(src, p ? p.nombre : "", size);
    if (!src) return '<span class="foto-mini sin-foto"' + state + ">" + ICON + "</span>";
    return (
      '<span class="foto-mini" data-ver-foto="1" data-titulo="' +
      esc(p ? p.nombre : "") +
      '"' +
      state +
      '><img class="foto-img" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' +
      esc(src) +
      '" alt="" width="' +
      size +
      '" height="' +
      size +
      '"></span>'
    );
  }

  function createIconNode() {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "22");
    svg.setAttribute("height", "22");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    ["M3 8l9-5 9 5v8l-9 5-9-5z", "M3 8l9 5 9-5M12 13v8"].forEach(function (d) {
      var p = document.createElementNS(ns, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    });
    return svg;
  }

  /** Simple large viewer. */
  function ver(src, title) {
    var s = validate(src);
    if (!s || !LP.ui) return;
    var viewer = document.createElement("div");
    viewer.className = "foto-visor";
    var img = document.createElement("img");
    img.src = s;
    img.alt = title || LP.t("fotos.2");
    img.referrerPolicy = "no-referrer";
    viewer.appendChild(img);
    LP.ui.modal({
      titulo: title || LP.t("fotos.1"),
      tam: "normal",
      contenido: viewer,
      botones: [{ texto: LP.t("sync.12"), clase: "btn-primario" }],
    });
  }
  /** Tapping a thumbnail opens the viewer and does NOT trigger the row (add to order, open record…). */
  function bind(el) {
    el.addEventListener(
      "click",
      function (ev) {
        var t = ev.target.closest ? ev.target.closest("[data-ver-foto]") : null;
        if (!t || !el.contains(t)) return;
        ev.preventDefault();
        ev.stopPropagation();
        var img = t.querySelector("img");
        if (img) ver(img.getAttribute("src"), t.getAttribute("data-titulo"));
      },
      true
    );
  }
  // If a photo doesn't load (offline and no copy), the placeholder comes back: never a broken-image icon.
  if (typeof document !== "undefined") {
    document.addEventListener(
      "error",
      function (ev) {
        var t = ev.target;
        if (
          t &&
          t.tagName === "IMG" &&
          t.classList &&
          t.classList.contains("foto-img") &&
          t.parentNode &&
          t.parentNode.classList
        ) {
          var w = t.parentNode;
          w.classList.add("sin-foto");
          w.removeAttribute("data-ver-foto");
          w.textContent = "";
          w.appendChild(createIconNode());
        }
      },
      true
    );
  }

  /** Shrinks an image (File) to ≤ 300 px and ~20 KB: WebP if the browser can encode it, otherwise JPEG. Promise of a data URL. */
  function reduce(file) {
    return new Promise(function (ok, bad) {
      if (!file || !/^image\//.test(file.type || "")) {
        bad(new Error(LP.t("fotos.3")));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () {
        bad(new Error(LP.t("marca.9")));
      };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () {
          bad(new Error(LP.t("marca.a")));
        };
        img.onload = function () {
          var esc0 = Math.min(1, SIDE / img.width, SIDE / img.height);
          var w = Math.max(1, Math.round(img.width * esc0)),
            h = Math.max(1, Math.round(img.height * esc0));
          var attempts = [
            ["image/webp", 0.75, 1],
            ["image/webp", 0.6, 1],
            ["image/jpeg", 0.75, 1],
            ["image/jpeg", 0.6, 0.8],
            ["image/jpeg", 0.5, 0.6],
            ["image/jpeg", 0.45, 0.45],
          ];
          var best = "";
          for (var i = 0; i < attempts.length; i++) {
            var cv = document.createElement("canvas"),
              f = attempts[i][2];
            cv.width = Math.max(1, Math.round(w * f));
            cv.height = Math.max(1, Math.round(h * f));
            var cx = cv.getContext("2d");
            cx.fillStyle = "#fff";
            cx.fillRect(0, 0, cv.width, cv.height);
            cx.drawImage(img, 0, 0, cv.width, cv.height);
            var d = cv.toDataURL(attempts[i][0], attempts[i][1]);
            if (attempts[i][0] === "image/webp" && d.indexOf("data:image/webp") !== 0) continue; // Safari no codifica WebP: salta a JPEG
            if (!validate(d)) continue;
            best = d;
            if (bytesDataURL(d) <= 24 * 1024) break;
          }
          if (best) ok(best);
          else bad(new Error(LP.t("fotos.4")));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  /** Opens the picker (camera or photo library on iPad) and delivers the photo already shrunk. */
  function choose(onReady, onError) {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/*";
    inp.className = "oculto";
    inp.setAttribute("aria-hidden", "true");
    document.body.appendChild(inp);
    inp.addEventListener("change", function () {
      var f = inp.files && inp.files[0];
      if (inp.parentNode) inp.parentNode.removeChild(inp);
      if (!f) return;
      reduce(f).then(onReady, function (e) {
        if (onError) onError(e);
      });
    });
    inp.click();
  }
  /** Can this person change photos? (only whoever edits the catalog) */
  function canEdit() {
    return !!(LP.permisos && LP.permisos.puede("catalogo:editar"));
  }

  return {
    validar: validate,
    usable: usable,
    fuente: font,
    hasOwnPhoto: hasOwnPhoto,
    miniaturaHtml: thumbnailHtml,
    ver: ver,
    enlazar: bind,
    reducir: reduce,
    elegir: choose,
    canEdit: canEdit,
    bytesDataURL: bytesDataURL,
    ICON: ICON,
    MAX_BYTES: MAX_BYTES,
    SIDE: SIDE,
  };
})();
